import { Prisma } from "@prisma/client";
import { daysAfter, findFirstStart, OLD_PRICE_DAYS, salesSelect } from "./sale-price";

/** With the sale that hasn't ended and the last one that has. */
export function historySelect(now: Date) {
  return {
    inShopSince: true,
    updatedAt: true,
    priceCents: true,
    priceChanges: { where: { createdAt: { gt: daysAfter(now, -OLD_PRICE_DAYS) } }, select: { fromCents: true, createdAt: true } },
    sales: { orderBy: { endsAt: "desc" }, take: 2, select: { id: true, ...salesSelect.select } }
  } as const satisfies Prisma.ProductSelect;
}

export function findStart(product: Prisma.ProductGetPayload<{ select: ReturnType<typeof historySelect> }>, now: Date) {
  return findFirstStart({ ...product, lastSaleEndedAt: product.sales.find(({ endsAt }) => endsAt <= now)?.endsAt ?? null });
}
