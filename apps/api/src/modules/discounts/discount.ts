import { OrderStatus, Prisma, StockHoldStatus } from "@prisma/client";

/** People type codes with small letters and spaces too. */
export function tidyCode(typed: string) {
  return typed.replace(/\s/g, "").toUpperCase();
}

/** Someone who is paying right now counts as well, or the last use could go to two people. A cancelled order gives its use back. */
export const isUse = {
  holdStatus: { in: [StockHoldStatus.HELD, StockHoldStatus.USED] },
  order: { isNot: { status: { in: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] } } }
} satisfies Prisma.PaymentWhereInput;
