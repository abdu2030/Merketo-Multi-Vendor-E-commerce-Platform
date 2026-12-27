import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, RefundStatus } from "@prisma/client";
import Stripe from "stripe";
import { SecurityLoggerService } from "../../common/logging/security-logger.service";
import { PrismaService } from "../prisma/prisma.service";
import { markRefused } from "./without-order";

// Someone is waiting for the page to answer. Whatever takes longer is sent by the next round.
const LONGEST_ANSWER_MS = 8_000;
// Far longer than Stripe gets to answer, so two of these never send the same refund together.
const RETRY_AFTER_MS = 5 * 60_000;
const MOST_AT_ONCE = 50;

/** Sends the money of refunds that are already decided and saved. Whatever goes wrong here, the buyer is still owed it. */
@Injectable()
export class RefundSender {
  private readonly stripe: Stripe | null;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
    private readonly securityLogger: SecurityLoggerService = new SecurityLoggerService()
  ) {
    const secretKey = config.get<string>("STRIPE_SECRET_KEY")?.trim();

    this.stripe = secretKey ? new Stripe(secretKey, { maxNetworkRetries: 0, timeout: LONGEST_ANSWER_MS }) : null;
  }

  /** Everything that couldn't be sent the first time. */
  async sendOwed() {
    const owed = await this.prisma.refund.findMany({
      where: { status: RefundStatus.OWED, ...isDue() },
      orderBy: { attemptedAt: { sort: "asc", nulls: "first" } },
      take: MOST_AT_ONCE,
      select: { id: true }
    });

    for (const { id } of owed) {
      await this.send(id);
    }
  }

  /** Never throws: the refund stays owed, and the next round tries again. */
  async send(id: string) {
    try {
      const claimed = await this.prisma.refund.updateMany({
        where: { id, status: RefundStatus.OWED, ...isDue() },
        data: { attemptedAt: new Date(), attempts: { increment: 1 } }
      });

      if (!claimed.count) {
        return;
      }

      const refund = await this.prisma.refund.findUniqueOrThrow({
        where: { id },
        select: { id: true, amountCents: true, attempts: true, providerRef: true, order: { select: { payment: { select: { providerRef: true } } } } }
      });
      const providerRef = await this.askStripe(refund);

      // Stripe can already have told us that it failed. That message wins.
      await this.prisma.refund.updateMany({
        where: { id, status: RefundStatus.OWED },
        data: { status: RefundStatus.SENT, providerRef, sentAt: new Date() }
      });
    } catch (error) {
      if (error instanceof RefusedError) {
        await failRefund(this.prisma, id, error.providerRef);
      }

      this.securityLogger.log("PAYMENT_REFUND_FAILED", { provider: "stripe", refundId: id, reason: error instanceof Error ? error.message : "unknown" }, "error");
    }
  }

  private async askStripe({ amountCents, attempts, id, order, providerRef: refusedRef }: OwedRefund) {
    if (!this.stripe || !order.payment) {
      throw new Error("There is no payment to refund.");
    }

    const { payment_intent: intent } = await this.stripe.checkout.sessions.retrieve(order.payment.providerRef);
    const paymentIntent = typeof intent === "string" ? intent : intent?.id;

    if (!paymentIntent) {
      throw new Error("Stripe has no payment to refund for this order.");
    }

    // Stripe forgets a key after a day, so an answer that never reached us could mean paying twice.
    const earlier = attempts > 1 ? await this.findEarlier(paymentIntent, id) : undefined;

    if (earlier) {
      return earlier.id;
    }

    try {
      const refund = await this.stripe.refunds.create(
        { payment_intent: paymentIntent, amount: amountCents, metadata: { refundId: id } },
        { idempotencyKey: `refund-${id}${refusedRef ? `-after-${refusedRef}` : ""}` }
      );

      if (isRefused(refund)) {
        throw new RefusedError(refund.id);
      }

      return refund.id;
    } catch (error) {
      // The whole payment went back by hand in Stripe, so the buyer has it. After a refusal it can mean the refund that was refused.
      if (!refusedRef && typeof error === "object" && error && "code" in error && error.code === "charge_already_refunded") {
        return null;
      }

      throw error;
    }
  }

  private async findEarlier(paymentIntent: string, refundId: string) {
    const { data } = await this.stripe!.refunds.list({ payment_intent: paymentIntent, limit: 100 });

    return data.find((refund) => refund.metadata?.refundId === refundId && !isRefused(refund));
  }
}

type OwedRefund = { id: string; amountCents: number; attempts: number; providerRef: string | null; order: { payment: { providerRef: string } | null } };

class RefusedError extends Error {
  constructor(readonly providerRef: string) {
    super("The bank refused it.");
  }
}

const isRefused = ({ status }: Stripe.Refund) => status === "failed" || status === "canceled";
/** Nobody is asking Stripe about it at this moment. */
export const isDue = () => ({ OR: [{ attemptedAt: null }, { attemptedAt: { lt: new Date(Date.now() - RETRY_AFTER_MS) } }] }) satisfies Prisma.RefundWhereInput;

/** Stripe can say days later that a bank refused the money. It is back with us then, and a person has to decide what to do. */
export async function recordRefusedRefund(prisma: PrismaService, refund: Stripe.Refund) {
  // The second is for a payment that never became an order.
  const { paymentId, refundId } = refund.metadata ?? {};

  if (!isRefused(refund)) {
    return { action: "ignored" as const };
  }

  const isNews = refundId ? await failRefund(prisma, refundId, refund.id) : paymentId ? await markRefused(prisma, paymentId, refund.id) : false;

  return { action: isNews ? ("refund_failed" as const) : ("ignored" as const) };
}

// A late message about an earlier try must not undo the one after it.
async function failRefund(prisma: PrismaService, id: string, providerRef: string) {
  const failed = await prisma.refund.updateMany({
    where: {
      id,
      OR: [
        { status: RefundStatus.SENT, providerRef },
        { status: RefundStatus.OWED, OR: [{ providerRef: null }, { providerRef: { not: providerRef } }] }
      ]
    },
    data: { status: RefundStatus.FAILED, providerRef, sentAt: null }
  });

  return failed.count === 1;
}
