import { PaymentStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

/** What we write down when someone gave the money back in Stripe itself, because Stripe doesn't say which refund that was. */
export const ALREADY_REFUNDED = "already-refunded";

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
