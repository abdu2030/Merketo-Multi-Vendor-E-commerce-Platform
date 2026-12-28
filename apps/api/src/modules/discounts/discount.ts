import { ConflictException } from "@nestjs/common";
import { DiscountKind, OrderStatus, Prisma, StockHoldStatus } from "@prisma/client";
import { formatMoney } from "../../common/format-money";

export const CODE_PATTERN = /^[A-Z0-9]{4,20}$/;

/** Stripe can't charge a card for less than this. */
const SMALLEST_PAYMENT_CENTS = 50;

/** What a buyer saves, and who pays for it: one stall, or the marketplace when storeId is null. */
export type AgreedDiscount = { codeId: string; code: string; kind: DiscountKind; storeId: string | null; cents: number };

export type DiscountedOrder = {
  items: { quantity: number; product: { priceCents: number; store: { id: string } } }[];
  /** Null as long as we don't know where the order goes. */
  deliveries: { delivers: boolean; priceCents: number; storeId: string }[] | null;
};

/** Everything we know about who wants to use a code. */
export type CodeUser = {
  userId?: string | null;
  email?: string;
  /** A payment page that is still open for this cart doesn't count, because it closes before the next one opens. */
  openCartId?: string;
};

/** People type codes with small letters and spaces too. */
export function tidyCode(typed: string) {
  return typed.replace(/\s/g, "").toUpperCase();
}

/** Someone who is paying right now counts as well, or the last use could go to two people. A cancelled order gives its use back. */
export const isUse = {
  holdStatus: { in: [StockHoldStatus.HELD, StockHoldStatus.USED] },
  order: { isNot: { status: { in: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] } } }
} satisfies Prisma.PaymentWhereInput;

const limitsSelect = { id: true, maxUses: true, oncePerBuyer: true } as const satisfies Prisma.DiscountCodeSelect;

const termsSelect = {
  ...limitsSelect,
  code: true,
  kind: true,
  amount: true,
  storeId: true,
  minSpendCents: true,
  startsAt: true,
  endsAt: true,
  store: { select: { name: true } }
} as const satisfies Prisma.DiscountCodeSelect;

type Terms = Prisma.DiscountCodeGetPayload<{ select: typeof termsSelect }>;
type Limits = Prisma.DiscountCodeGetPayload<{ select: typeof limitsSelect }>;

/** What a code takes off this order. When it can't be used, the error says why in words for the buyer. */
export async function findDiscount(db: Prisma.TransactionClient, typed: string, order: DiscountedOrder, user: CodeUser) {
  const code = tidyCode(typed);
  const terms = CODE_PATTERN.test(code) ? await db.discountCode.findUnique({ where: { code }, select: termsSelect }) : null;

  if (!terms) {
    throw new ConflictException("We don’t know this code. Check how it’s spelled.");
  }

  const cents = workOut(terms, order);

  await assertUseLeft(db, terms, user);

  return { agreed: { codeId: terms.id, code, kind: terms.kind, storeId: terms.storeId, cents } satisfies AgreedDiscount, terms };
}

/** Call this right before saving a payment that uses the code. Everyone else who wants the code waits until it is saved. */
export async function holdUse(tx: Prisma.TransactionClient, codeId: string, user: CodeUser) {
  const [limits] = await tx.discountCode.updateManyAndReturn({ where: { id: codeId }, data: { updatedAt: new Date() }, select: limitsSelect });

  if (!limits) {
    throw new ConflictException("This discount code has just been taken away. Remove it to go on.");
  }

  await assertUseLeft(tx, limits, user);
}

function workOut({ amount, endsAt, kind, minSpendCents, startsAt, store, storeId }: Terms, { deliveries, items }: DiscountedOrder, now = new Date()) {
  if (startsAt > now) {
    throw new ConflictException("This code can’t be used yet.");
  }

  if (endsAt && endsAt <= now) {
    throw new ConflictException("This code has ended.");
  }

  const priceOf = (list: DiscountedOrder["items"]) => list.reduce((total, { product, quantity }) => total + product.priceCents * quantity, 0);
  const feesOf = (list: { priceCents: number }[]) => list.reduce((total, { priceCents }) => total + priceCents, 0);
  const itemsCents = priceOf(storeId ? items.filter(({ product }) => product.store.id === storeId) : items);

  if (store && !itemsCents) {
    throw new ConflictException(`This code is for things from ${store.name}, and your cart has none.`);
  }

  if (minSpendCents && itemsCents < minSpendCents) {
    throw new ConflictException(
      `This code works from ${formatMoney(minSpendCents, "USD")}${store ? ` at ${store.name}` : ""}. Add ${formatMoney(minSpendCents - itemsCents, "USD")} more to use it.`
    );
  }

  const parcels = deliveries?.filter((delivery) => !storeId || delivery.storeId === storeId) ?? [];

  // There is nothing to take off yet. If a stall can't send its things there, the page says that already.
  if (kind === DiscountKind.FREE_DELIVERY && (!deliveries || parcels.some(({ delivers }) => !delivers))) {
    return 0;
  }

  const cents = {
    PERCENT: () => Math.round((itemsCents * amount) / 100),
    AMOUNT: () => Math.min(amount, itemsCents),
    FREE_DELIVERY: () => feesOf(parcels)
  }[kind]();

  if (!cents) {
    throw new ConflictException(
      kind === DiscountKind.FREE_DELIVERY ? "Delivery is already free, so you don’t need this code." : "This code takes nothing off what’s in your cart."
    );
  }

  if (priceOf(items) + feesOf(deliveries ?? []) - cents < SMALLEST_PAYMENT_CENTS) {
    throw new ConflictException(`We can’t take payments under ${formatMoney(SMALLEST_PAYMENT_CENTS, "USD")}. Add something else to use this code.`);
  }

  return cents;
}

async function assertUseLeft(db: Prisma.TransactionClient, { id, maxUses, oncePerBuyer }: Limits, { email, openCartId, userId }: CodeUser) {
  const uses: Prisma.PaymentWhereInput = {
    discountCodeId: id,
    ...isUse,
    ...(openCartId ? { NOT: { cartId: openCartId, holdStatus: StockHoldStatus.HELD } } : {})
  };

  if (maxUses !== null && (await db.payment.count({ where: uses })) >= maxUses) {
    throw new ConflictException("This code has been used up.");
  }

  if (!oncePerBuyer) {
    return;
  }

  const theirs: Prisma.PaymentWhereInput[] = [
    ...(userId ? [{ buyerId: userId }] : []),
    // The same person may have bought with an account one time, and without it another time.
    ...(email ? [{ buyer: { email } }, { checkoutSnapshot: { path: ["contact", "email"], equals: email } }] : [])
  ];

  if (theirs.length && (await db.payment.findFirst({ where: { ...uses, OR: theirs }, select: { id: true } }))) {
    throw new ConflictException("You’ve already used this code, and it works once for each person. Go on without it.");
  }
}
