import { PaymentStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

/** What we write down when someone gave the money back in Stripe itself, because Stripe doesn't say which refund that was. */
export const ALREADY_REFUNDED = "already-refunded";
/** Checkout tries again every 10 minutes, so most of them never need a person. */
const HOURS_TO_TRY = 1;

/**
 * Someone paid and their order couldn't be made, so the money has to go back, and it doesn't get there:
 * Stripe keeps saying no, or it took the refund and the bank refused it later.
 */
export function stuckWithoutOrder(now = new Date()) {
  return {
    orderId: null,
    refundReason: { not: null },
    status: PaymentStatus.PAID,
    OR: [{ refundRef: { not: null } }, { createdAt: { lt: new Date(now.getTime() - HOURS_TO_TRY * 3_600_000) } }]
  } satisfies Prisma.PaymentWhereInput;
}

// Longer than Stripe gets to answer, with the repeats that its library does by itself.
const LONGEST_TRY_MS = 5 * 60_000;

/** A person can note that the buyer has the money some other way: after the bank refused it, or between two tries. Never during a try, or they could get it twice. */
export const canBeSettled = () => ({ OR: [{ refundRef: { not: null } }, { updatedAt: { lt: new Date(Date.now() - LONGEST_TRY_MS) } }] }) satisfies Prisma.PaymentWhereInput;

/** The bank said no, so the money is back with us, also when the buyer was told that it is on its way. From here a person has to pay them. */
export async function markRefused(prisma: PrismaService, id: string, refundRef: string) {
  const refused = await prisma.payment.updateMany({
    where: {
      id,
      orderId: null,
      refundReason: { not: null },
      // The bank can be faster than our own note that Stripe took it.
      OR: [{ status: PaymentStatus.REFUNDED, refundRef: { in: [refundRef, ALREADY_REFUNDED] } }, { status: PaymentStatus.PAID, refundRef: null }]
    },
    data: { status: PaymentStatus.PAID, refundRef, refundedAt: null }
  });

  return refused.count === 1;
}
