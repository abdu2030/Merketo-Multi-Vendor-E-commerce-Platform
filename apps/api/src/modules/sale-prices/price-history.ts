import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describeDays } from "../delivery/delivery";
import { daysAfter, findFirstStart, findOwnSale, hasOldPrice, OLD_PRICE_DAYS, salesSelect } from "./sale-price";

type Tx = Prisma.TransactionClient;
type Sale = { startsAt: Date; endsAt: Date; priceCents: number };
type Prices = { id: string; inShopSince: Date | null; priceCents: number; sales: Sale[]; variants: { id: string; priceDeltaCents: number; pricedSince: Date }[] };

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

/** What shoppers paid until now decides which old price a sale can show later. During a sale, the prices stay. Call it with the product locked. */
export async function keepPriceChanges(tx: Tx, before: Prices, saved: Prices) {
  const [sale] = before.sales;
  const own = findOwnSale(before);
  const old = new Map(before.variants.map((variant) => [variant.id, { ...variant, cents: before.priceCents + variant.priceDeltaCents }]));
  const isNewPrice = saved.priceCents !== before.priceCents;
  const changed = saved.variants.flatMap(({ id, priceDeltaCents }) => {
    const was = old.get(id);
    const cents = saved.priceCents + priceDeltaCents;

    return was && was.cents !== cents ? [{ ...was, isRaised: cents > was.cents }] : [];
  });

  // A choice that shows no old price can still be put right.
  if (own && (isNewPrice || changed.some((variant) => hasOldPrice(variant, sale)))) {
    const day = new Date(own.endsOn);

    throw new ConflictException(`This has a sale price until ${describeDays(day, day)}. End the sale before you change its usual price.`);
  }

  const raisedIds = changed.filter(({ isRaised }) => isRaised).map(({ id }) => id);

  if (raisedIds.length) {
    await tx.productVariant.updateMany({ where: { id: { in: raisedIds } }, data: { pricedSince: new Date() } });
  }

  if (isNewPrice && before.inShopSince) {
    await tx.priceChange.create({ data: { productId: saved.id, fromCents: before.priceCents, toCents: saved.priceCents } });
  }
}

/**
 * Something comes into the shop, or back. Nobody saw its price while it was out, so those days don't count: whatever counts
 * from a day moves along. A price that was raised in the meantime starts today.
 */
export async function enterShop(tx: Tx, productId: string) {
  const now = new Date();
  const { inShopSince, leftShopAt, sales } = await tx.product.findUniqueOrThrow({
    where: { id: productId },
    select: { inShopSince: true, leftShopAt: true, sales: { where: { endsAt: { gt: now } }, select: { id: true, startsAt: true, endsAt: true } } }
  });
  const [sale] = sales;
  const awayMs = leftShopAt ? now.getTime() - leftShopAt.getTime() : 0;

  // The old price of a sale that began while it was in the shop is settled.
  if (leftShopAt && sale && sale.startsAt <= leftShopAt) {
    await tx.product.update({ where: { id: productId }, data: { leftShopAt: null } });
    return;
  }

  await tx.product.update({ where: { id: productId }, data: { inShopSince: inShopSince ? new Date(inShopSince.getTime() + awayMs) : now, leftShopAt: null } });

  if (awayMs) {
    await tx.$executeRaw`UPDATE price_changes SET "createdAt" = LEAST(${now}, "createdAt" + ${awayMs} * INTERVAL '1 millisecond') WHERE "productId" = ${productId}`;
    await tx.$executeRaw`UPDATE product_variants SET "pricedSince" = LEAST(${now}, "pricedSince" + ${awayMs} * INTERVAL '1 millisecond') WHERE "productId" = ${productId}`;
  }

  if (sale) {
    await moveSale(tx, productId, sale, now);
  }
}

/** A planned sale waits until its old price is a real one. When that takes too long, there is no sale. */
async function moveSale(tx: Tx, productId: string, { endsAt, id, startsAt }: { id: string; startsAt: Date; endsAt: Date }, now: Date) {
  const product = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: historySelect(now) });
  const { at } = findStart(product, now);

  if (at <= startsAt) {
    return;
  }

  await (at < endsAt ? tx.productSale.update({ where: { id }, data: { startsAt: at } }) : tx.productSale.delete({ where: { id } }));
}
