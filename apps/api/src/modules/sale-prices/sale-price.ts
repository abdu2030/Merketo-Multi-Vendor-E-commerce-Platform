import { Prisma } from "@prisma/client";
import { describeDays, toDay } from "../delivery/delivery";

const DAY_MS = 24 * 60 * 60_000;

/**
 * The old price next to a sale has to be one that shoppers really paid. So for this many days before the sale, nobody
 * could pay less. A sale doesn't last longer than that either, or the old price would only be a story.
 */
export const OLD_PRICE_DAYS = 30;

/** Enough to know what a product costs. The newest sale is the only one that may not have ended yet. */
export const salesSelect = {
  orderBy: { endsAt: "desc" },
  take: 1,
  select: { priceCents: true, startsAt: true, endsAt: true }
} as const satisfies Prisma.Product$salesArgs;

type Sale = { priceCents: number; startsAt: Date; endsAt: Date };
type Priced = { priceCents: number; sales: Sale[] };
type Choice = { pricedSince: Date; priceDeltaCents: number };

/** Sales that go on right now, for the database. `priceNow` uses the same rule. */
export function onNow(now = new Date()) {
  return { startsAt: { lte: now }, endsAt: { gt: now } } satisfies Prisma.ProductSaleWhereInput;
}

/** What shoppers pay for a product, or for one choice of it. During a sale, also what it cost before and the last day of the sale. */
export function priceNow({ priceCents, sales: [sale] }: Priced, choice?: Choice | null, now = new Date()) {
  const usualCents = priceCents + (choice?.priceDeltaCents ?? 0);

  if (!sale || sale.startsAt > now || sale.endsAt <= now) {
    return { priceCents: usualCents, oldPriceCents: null, saleEndsOn: null };
  }

  // A dearer choice can be new, or have gone up. Then it is in the sale, but without an old price.
  const isDearer = usualCents > priceCents;

  return {
    priceCents: usualCents - (priceCents - sale.priceCents),
    oldPriceCents: choice && isDearer && !hasOldPrice(choice, sale) ? null : usualCents,
    saleEndsOn: lastDayOf(sale)
  };
}

/** Whether nobody could pay less for this choice in the days before the sale. */
export function hasOldPrice({ pricedSince }: Pick<Choice, "pricedSince">, { startsAt }: Pick<Sale, "startsAt">) {
  return pricedSince <= daysAfter(startsAt, -OLD_PRICE_DAYS);
}

/** What the seller sees: the sale that goes on or still has to start. */
export function findOwnSale({ sales: [sale] }: Pick<Priced, "sales">, now = new Date()) {
  return sale && sale.endsAt > now
    ? { priceCents: sale.priceCents, startsOn: toDay(sale.startsAt), endsOn: lastDayOf(sale), isOn: sale.startsAt <= now }
    : null;
}

type History = {
  /** Null for something that came into the shop before we kept this. */
  inShopSince: Date | null;
  updatedAt: Date;
  priceCents: number;
  priceChanges: { fromCents: number; createdAt: Date }[];
  /** Null when it has had no sale yet. */
  lastSaleEndedAt: Date | null;
};

/** The first moment that a sale can start, with the reason why it can't be sooner. */
export function findFirstStart({ inShopSince, lastSaleEndedAt, priceCents, priceChanges, updatedAt }: History) {
  // A lower price doesn't matter, because everyone paid more before. That also forgives a typing mistake that is put right.
  const raises = priceChanges.filter(({ fromCents }) => fromCents < priceCents).map(({ createdAt }) => createdAt);
  const pricedSince = latest([inShopSince ?? updatedAt, ...raises]);

  return lastSaleEndedAt && lastSaleEndedAt > pricedSince
    ? { at: daysAfter(lastSaleEndedAt, OLD_PRICE_DAYS), why: `Its last sale ended on ${describeDays(lastSaleEndedAt, lastSaleEndedAt)}.` }
    : { at: daysAfter(pricedSince, OLD_PRICE_DAYS), why: `We haven’t seen it in the shop at this price for ${OLD_PRICE_DAYS} days yet.` };
}

export function daysAfter(date: Date, days: number) {
  return new Date(date.getTime() + days * DAY_MS);
}

function lastDayOf({ endsAt }: Sale) {
  return toDay(new Date(endsAt.getTime() - 1));
}

function latest(dates: Date[]) {
  return new Date(Math.max(...dates.map(Number)));
}
