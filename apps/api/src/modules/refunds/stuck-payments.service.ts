import { ConflictException, Injectable } from "@nestjs/common";
import { PaymentStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { readCheckoutSnapshot } from "../checkout/checkout-purchase";
import { PrismaService } from "../prisma/prisma.service";
import { hideClosedAddress } from "../users/closed-account";
import { canBeSettled, stuckWithoutOrder } from "./without-order";

const PAYMENTS_ON_A_PAGE = 20;

/** Payments that never became an order, and whose money doesn't get back to the buyer. */
@Injectable()
export class StuckPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService
  ) {}

  /** The oldest first. */
  async list(page = 1) {
    const payments = await this.prisma.payment.findMany({
      where: stuckWithoutOrder(),
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAYMENTS_ON_A_PAGE,
      // One more than fits, to know whether there is another page.
      take: PAYMENTS_ON_A_PAGE + 1,
      select: {
        id: true,
        providerRef: true,
        amountCents: true,
        currency: true,
        refundReason: true,
        refundRef: true,
        createdAt: true,
        checkoutSnapshot: true,
        buyer: { select: { fullName: true, email: true } }
      }
    });

    return {
      items: payments.slice(0, PAYMENTS_ON_A_PAGE).map(({ buyer, checkoutSnapshot, providerRef, refundReason, refundRef, ...payment }) => ({
        ...payment,
        buyer: buyer ? hideClosedAddress(buyer) : (readCheckoutSnapshot(checkoutSnapshot)?.contact ?? null),
        whyNoOrder: refundReason,
        /** What Stripe calls the payment, or the refund that the bank refused. */
        stripeRef: refundRef ?? providerRef,
        isRefused: refundRef !== null
      })),
      hasMore: payments.length > PAYMENTS_ON_A_PAGE
    };
  }

  /** The buyer has this money, so nobody has to look at it any more, and we stop asking Stripe to send it. */
  async settle(adminUserId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const stuck = { id, ...stuckWithoutOrder() };
      const before = await tx.payment.findFirst({ where: stuck, select: { amountCents: true, refundRef: true } });
      const settled = await tx.payment.updateMany({
        where: { AND: [stuck, canBeSettled()] },
        // Not the refund that was refused, or Stripe's next message about it would open this again.
        data: { status: PaymentStatus.REFUNDED, refundRef: "paid-another-way", refundedAt: new Date() }
      });

      if (!settled.count) {
        throw new ConflictException(
          before ? "We’re still trying to send it. Wait 5 minutes, then look again." : "This payment has just changed. Look at it again before you decide."
        );
      }

      await this.auditLogs.create(
        {
          actorUserId: adminUserId,
          action: "PAYMENT_REFUND_SETTLED",
          entity: "Payment",
          entityId: id,
          metadata: { amountCents: before?.amountCents, refusedRef: before?.refundRef }
        },
        tx
      );
    });
  }
}
