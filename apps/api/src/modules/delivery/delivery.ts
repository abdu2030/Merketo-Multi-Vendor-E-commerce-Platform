import { Prisma } from "@prisma/client";
import { Country, EVERYWHERE_ELSE } from "./places";

export const deliveryTermsSelect = {
  dispatchDays: true,
  deliveryRates: { select: { place: true, priceCents: true, freeFromCents: true, minDays: true, maxDays: true } }
} as const satisfies Prisma.StoreSelect;

export type DeliveryTerms = Prisma.StoreGetPayload<{ select: typeof deliveryTermsSelect }>;

/** What it costs to have one stall's things sent somewhere, and when they arrive. Days look like "2026-12-28". */
export type DeliveryQuote = {
  delivers: boolean;
  priceCents: number;
  /** Spend this much at the stall and delivery is free. */
  freeFromCents: number | null;
  /** The three days are null when the stall hasn't set its delivery prices, so we can't tell. */
  sendBy: string | null;
  arrivesFrom: string | null;
  arrivesTo: string | null;
};

const DAY_MS = 86_400_000;
const unknown = { priceCents: 0, freeFromCents: null, sendBy: null, arrivesFrom: null, arrivesTo: null };

export function quoteDelivery(
  { deliveryRates, dispatchDays }: DeliveryTerms,
  country: Country | null,
  itemsCents: number,
  today = new Date()
): DeliveryQuote {
  if (!deliveryRates.length) {
    return { delivers: true, ...unknown };
  }

  const rate = country && findRate(deliveryRates, country);

  if (!rate) {
    return { delivers: false, ...unknown };
  }

  const { freeFromCents, maxDays, minDays, priceCents } = rate;
  const sendBy = addWorkingDays(today, dispatchDays ?? 1);

  return {
    delivers: true,
    priceCents: freeFromCents !== null && itemsCents >= freeFromCents ? 0 : priceCents,
    freeFromCents,
    sendBy: toDay(sendBy),
    arrivesFrom: toDay(addWorkingDays(sendBy, minDays)),
    arrivesTo: toDay(addWorkingDays(sendBy, maxDays))
  };
}

/** The waiting times that shoppers can choose from, in days. */
export const ARRIVAL_LIMITS = [3, 7, 14, 30];

/** Whether everything from this stall is there within so many days. No, when the stall hasn't said how long it takes. */
export function arrivesWithin(terms: DeliveryTerms, country: Country | null, days: number, today = new Date()) {
  const { arrivesTo } = quoteDelivery(terms, country, 0, today);

  return arrivesTo !== null && Date.parse(arrivesTo) - Date.parse(toDay(today)) <= days * DAY_MS;
}

/** A price for the country itself counts before one for its continent, and that one before "everywhere else". */
function findRate(rates: DeliveryTerms["deliveryRates"], { code, continent }: Country) {
  return [code, continent, EVERYWHERE_ELSE].flatMap((place) => rates.filter((rate) => rate.place === place)).at(0);
}

type OrderedItem = {
  quantity: number;
  product: { priceCents: number; store: DeliveryTerms & { id: string; name: string } };
};

/** One answer for each stall, because each sends its own things. */
export function quoteEachStall(items: OrderedItem[], country: Country | null, today = new Date()) {
  const stalls = new Map<string, { itemsCents: number; store: OrderedItem["product"]["store"] }>();

  for (const { product, quantity } of items) {
    const stall = stalls.get(product.store.id) ?? { itemsCents: 0, store: product.store };

    stall.itemsCents += product.priceCents * quantity;
    stalls.set(product.store.id, stall);
  }

  return [...stalls.values()].map(({ itemsCents, store }) => ({
    storeId: store.id,
    storeName: store.name,
    ...quoteDelivery(store, country, itemsCents, today)
  }));
}

export type StallDelivery = ReturnType<typeof quoteEachStall>[number];

export function deliveryTotalOf(deliveries: { priceCents: number }[]) {
  return deliveries.reduce((total, { priceCents }) => total + priceCents, 0);
}

/** Monday to Friday. Counted in UTC, so that every server and browser gives the same day. */
export function addWorkingDays(from: Date, days: number) {
  const day = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));

  for (let left = days; left > 0; ) {
    day.setUTCDate(day.getUTCDate() + 1);
    left -= isWeekend(day) ? 0 : 1;
  }

  return day;
}

/** How many working days started since then. `addWorkingDays` the other way around. */
export function countWorkingDays(from: Date, to: Date) {
  let count = 0;

  while (addWorkingDays(from, count + 1) <= to) {
    count += 1;
  }

  return count;
}

function isWeekend(day: Date) {
  return day.getUTCDay() === 0 || day.getUTCDay() === 6;
}

export function toDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** "28 to 30 December" */
export function describeDays(from: Date, to: Date) {
  const show = (day: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(day);

  if (from.getTime() === to.getTime()) {
    return show(to);
  }

  return `${from.getUTCMonth() === to.getUTCMonth() ? from.getUTCDate() : show(from)} to ${show(to)}`;
}
