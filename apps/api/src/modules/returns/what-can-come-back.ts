import { OrderStatus, Prisma, RefundDecider, ReturnReason, ReturnStatus } from "@prisma/client";
import { toDay } from "../delivery/delivery";
import { expectArrival } from "../delivery/expect-arrival";
import { isClosed } from "../orders/order-status";
import { hasLeftStall } from "../orders/parcel-steps";
import { leftWithStall, RefundableOrder } from "../refunds/what-is-left";

/** How long buyers have after something arrives. The web app promises the same number in lib/brand.ts. */
export const RETURN_DAYS = 30;
/** How long a stall has to answer before the marketplace looks at it. */
export const ANSWER_DAYS = 3;
/** How long a buyer has to send it. After that, a stall can say no, also when the marketplace had said yes. */
export const SEND_DAYS = 14;
/** How long a parcel can be on its way back before the marketplace asks where the buyer's money is. */
const DAYS_ON_THE_WAY_BACK = 10;
const DAY = 86_400_000;

/** Reasons that aren't the buyer's doing. The stall then pays to get it back, and gives back what the delivery cost. */
const stallsFault = new Set<ReturnReason>([ReturnReason.FAULTY, ReturnReason.NOT_AS_SHOWN, ReturnReason.WRONG_THING, ReturnReason.NOT_ARRIVED]);
const waiting = new Set<ReturnStatus>([ReturnStatus.ASKED, ReturnStatus.ACCEPTED, ReturnStatus.SENT]);

const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);

/** The buyer never got it, so there is nothing to send back. */
export const isMissing = ({ reason }: { reason: ReturnReason }) => reason === ReturnReason.NOT_ARRIVED;
export const isStallsFault = (reason: ReturnReason) => stallsFault.has(reason);
export const isWaiting = (status: ReturnStatus) => waiting.has(status);

/** What is needed to work out what a buyer can still return. */
export const returnsSelect = {
  where: { status: { not: ReturnStatus.WITHDRAWN } },
  orderBy: { createdAt: "asc" },
  select: {
    id: true,
    storeId: true,
    reason: true,
    note: true,
    deliveryCents: true,
    status: true,
    answer: true,
    answeredBy: true,
    answeredAt: true,
    courier: true,
    trackingNumber: true,
    sentAt: true,
    helpNote: true,
    helpAskedAt: true,
    createdAt: true,
    refunds: { select: { lines: { select: { orderItemId: true, amountCents: true } } } },
    items: { orderBy: { id: "asc" }, select: { orderItemId: true, quantity: true, amountCents: true } },
    photos: { orderBy: { createdAt: "asc" }, select: { id: true, url: true } }
  }
} as const satisfies Prisma.Order$returnsArgs;

export type ReturnRecord = Prisma.OrderReturnGetPayload<{ select: typeof returnsSelect.select }>;

type ReturnableOrder = Omit<RefundableOrder, "deliveries" | "items"> & {
  placedAt: Date;
  deliveries: (RefundableOrder["deliveries"][number] & Record<"sendBy" | "arrivesFrom" | "arrivesTo", Date>)[];
  items: (RefundableOrder["items"][number] & { quantity: number; sentAt: Date | null; deliveredAt: Date | null; buyerGotItAt: Date | null })[];
  returns: Pick<ReturnRecord, "deliveryCents" | "items" | "status" | "storeId">[];
};

/** What a buyer can give back to one stall now. Null when there is nothing. */
export function returnableAt(order: ReturnableOrder, storeId: string, now = new Date()) {
  const { deliveryLeftCents, items: left } = leftWithStall(order, storeId);
  const theirs = order.items.filter((item) => item.storeId === storeId && !isClosed(item.sellerFulfillmentStatus));
  const delivery = order.deliveries.find((one) => one.storeId === storeId);
  const others = order.returns.filter((one) => one.storeId === storeId);
  // The latest day we know of, for orders from before we kept when something arrived.
  const arrivedBy = Math.max(order.placedAt.getTime(), delivery?.arrivesTo.getTime() ?? 0);
  const piecesIn = (returns: typeof others, itemId: string) => returns.flatMap(({ items }) => items).filter(({ orderItemId }) => orderItemId === itemId);
  const alreadyAsked = (itemId: string) => sum(piecesIn(others, itemId).map(({ quantity }) => quantity));
  const open = others.filter(({ status }) => isWaiting(status));
  const kept = theirs.map((item) => ({ ...item, asked: alreadyAsked(item.id) })).filter(({ asked, quantity }) => quantity > asked);
  const items = kept.flatMap(({ asked, buyerGotItAt, deliveredAt, id, paidCents, quantity, sellerFulfillmentStatus: status, sentAt, totalCents }) => {
    // What another return already promises can't be promised twice.
    const leftCents = left.find((item) => item.id === id)!.leftCents - sum(piecesIn(open, id).map(({ amountCents }) => amountCents));
    // The buyer's days haven't begun before it has arrived. When that was in doubt, they know best.
    const arrivedAt = buyerGotItAt?.getTime() ?? (status === OrderStatus.DELIVERED ? (deliveredAt?.getTime() ?? Math.max(arrivedBy, sentAt?.getTime() ?? 0)) : null);
    const until = arrivedAt === null ? null : toDay(new Date(arrivedAt + RETURN_DAYS * DAY));

    if (!hasLeftStall(status) || leftCents <= 0 || (until && until < toDay(now))) {
      return [];
    }

    // The buyer paid for all of them together, so a part of them gets a part of that, to the cent.
    const worth = (count: number) => Math.round(((paidCents ?? totalCents) * count) / quantity);
    const amountsCents = Array.from({ length: quantity - asked }, (_, index) => Math.min(worth(asked + index + 1) - worth(asked), leftCents));
    const isLate = toDay(expectArrival(sentAt ?? order.placedAt, delivery).to) < toDay(now);

    return [{
      itemId: id,
      amountsCents,
      until,
      /** The buyer can say that it never came: when it should have been there, or when the stall says that it is. But not after they said that they have it. */
      canBeMissing: !buyerGotItAt && (status === OrderStatus.DELIVERED || isLate)
    }];
  });

  if (!items.length) {
    return null;
  }

  const promised = sum(open.map(({ deliveryCents }) => deliveryCents));
  const keepsSomething = items.length < kept.length || others.some(({ status }) => status === ReturnStatus.REFUSED);

  return {
    items,
    /** Comes back too when the stall is to blame and the buyer keeps nothing. */
    deliveryCents: keepsSomething ? 0 : Math.max(0, deliveryLeftCents - promised)
  };
}

/** What the buyer gets back for the things they chose. Null when that isn't on offer. */
export function priceReturn(offer: NonNullable<ReturnType<typeof returnableAt>>, chosen: { itemId: string; quantity: number }[], reason: ReturnReason) {
  const items = chosen.map(({ itemId, quantity }) => ({ orderItemId: itemId, quantity, amountCents: offer.items.find((item) => item.itemId === itemId)?.amountsCents[quantity - 1] }));

  if (!items.length || new Set(chosen.map(({ itemId }) => itemId)).size !== chosen.length) {
    return null;
  }

  if (isMissing({ reason }) && offer.items.some(({ canBeMissing, itemId }) => !canBeMissing && chosen.some((one) => one.itemId === itemId))) {
    return null;
  }

  const priced = items.flatMap(({ amountCents, ...item }) => (amountCents ? { ...item, amountCents } : []));

  if (priced.length !== items.length) {
    return null;
  }

  const keepsNothing = offer.items.every(({ amountsCents, itemId }) => chosen.some((one) => one.itemId === itemId && one.quantity === amountsCents.length));
  const deliveryCents = isStallsFault(reason) && keepsNothing ? offer.deliveryCents : 0;

  return { items: priced, deliveryCents, amountCents: promisedCents({ items: priced, deliveryCents }) };
}

type Promised = Pick<ReturnRecord, "deliveryCents" | "items" | "refunds">;

/** What the buyer got back for one thing in a return, or for its delivery. */
const refundedFor = ({ refunds }: Promised, itemId: string | null) =>
  sum(refunds.flatMap(({ lines }) => lines).filter(({ orderItemId }) => orderItemId === itemId).map(({ amountCents }) => amountCents));

/**
 * What the buyer was promised and didn't get, as far as the stall still has it. It is worked out for each thing,
 * because money for one thing doesn't make up for another. What is left counts too: money can go back without anyone saying which return it is for.
 */
export function whatIsMissing(one: Promised, left: ReturnType<typeof leftWithStall>) {
  const missing = (itemId: string | null, promised: number, leftCents = 0) => Math.max(0, Math.min(promised - refundedFor(one, itemId), leftCents));
  const items = one.items.map(({ amountCents, orderItemId }) => ({ itemId: orderItemId, amountCents: missing(orderItemId, amountCents, left.items.find(({ id }) => id === orderItemId)?.leftCents) }));
  const deliveryCents = missing(null, one.deliveryCents, left.deliveryLeftCents);

  return { items, deliveryCents, totalCents: sum(items.map(({ amountCents }) => amountCents)) + deliveryCents };
}

/** Whether the buyer can ask the marketplace to look at it: once, after the stall said no or gave back less. */
export function canAskForHelp(one: Pick<ReturnRecord, "answeredBy" | "deliveryCents" | "helpAskedAt" | "items" | "refunds" | "status">, left: ReturnType<typeof leftWithStall>) {
  return one.answeredBy === RefundDecider.SELLER && !one.helpAskedAt && !isWaiting(one.status) && whatIsMissing(one, left).totalCents > 0;
}

/** What the buyer said never came, and can still say that they have. After a no, they have as long for that as for a return. */
export function mayStillCome(one: Pick<ReturnRecord, "answeredAt" | "answeredBy" | "deliveryCents" | "helpAskedAt" | "items" | "reason" | "refunds">, left: ReturnType<typeof leftWithStall>, now = new Date()) {
  const isWithUs = one.helpAskedAt && one.answeredBy === RefundDecider.SELLER;
  const isOver = !isWithUs && one.answeredAt && one.answeredAt.getTime() + RETURN_DAYS * DAY < now.getTime();

  return isMissing(one) && !isOver ? whatIsMissing(one, left).items.flatMap(({ amountCents, itemId }) => (amountCents ? itemId : [])) : [];
}

/** What is left of a claim when some of it came after all, and what the buyer still waits for in that. Null when they can't say that it came. */
export function leftOfClaim(one: ReturnRecord, arrived: { itemId: string; quantity: number }[], left: ReturnType<typeof leftWithStall>, now = new Date()) {
  const expected = mayStillCome(one, left, now);
  const cameOf = (id: string) => arrived.find(({ itemId }) => itemId === id)?.quantity ?? 0;

  if (!arrived.every(({ itemId, quantity }) => expected.includes(itemId) && one.items.some((item) => item.orderItemId === itemId && item.quantity >= quantity))) {
    return null;
  }

  // The money goes down with the number of things.
  const items = one.items
    .map(({ amountCents, orderItemId, quantity }) => ({ orderItemId, quantity: quantity - cameOf(orderItemId), amountCents: Math.round((amountCents * (quantity - cameOf(orderItemId))) / quantity) }))
    .filter(({ quantity }) => quantity > 0);
  const owed = whatIsMissing({ ...one, deliveryCents: 0, items }, left).items;

  return { items, stillMissing: items.filter(({ orderItemId }) => owed.some(({ amountCents, itemId }) => itemId === orderItemId && amountCents)) };
}

/** What the buyer got back for it. The same refund can be for other things too. */
export const refundedCents = (one: Promised) => sum([...one.items.map(({ orderItemId }) => orderItemId), null].map((itemId) => refundedFor(one, itemId)));

/** What the buyer was told they get back. */
export function promisedCents({ deliveryCents, items }: { deliveryCents: number; items: { amountCents: number }[] }) {
  return sum(items.map(({ amountCents }) => amountCents)) + deliveryCents;
}

export const sendUntil = (acceptedAt: Date) => new Date(acceptedAt.getTime() + SEND_DAYS * DAY);

export type Answer = "GIVE_BACK" | "SEND_BACK" | "REFUSE";

/** What a seller or an administrator can answer to a return now. After the marketplace has decided, the seller can't undo it. */
export function answersFor(by: "SELLER" | "ADMIN", one: Answerable, now = new Date()) {
  return answersTo(by, one, now).filter((answer) => answer !== "SEND_BACK" || !isMissing(one));
}

type Answerable = Pick<ReturnRecord, "answeredAt" | "answeredBy" | "helpAskedAt" | "reason" | "status">;

function answersTo(by: "SELLER" | "ADMIN", { answeredAt, answeredBy, helpAskedAt, status }: Answerable, now: Date): Answer[] {
  const isAdmin = by === RefundDecider.ADMIN;
  const saidSeller = answeredBy === RefundDecider.SELLER;

  switch (status) {
    case ReturnStatus.ASKED:
      return ["SEND_BACK", "GIVE_BACK", "REFUSE"];
    case ReturnStatus.ACCEPTED:
      return isAdmin || saidSeller || (answeredAt && toDay(sendUntil(answeredAt)) < toDay(now)) ? ["GIVE_BACK", "REFUSE"] : ["GIVE_BACK"];
    case ReturnStatus.SENT:
      return ["GIVE_BACK", "REFUSE"];
    case ReturnStatus.REFUSED:
      return saidSeller && isAdmin ? ["SEND_BACK", "GIVE_BACK", "REFUSE"] : saidSeller || isAdmin ? ["SEND_BACK", "GIVE_BACK"] : [];
    case ReturnStatus.REFUNDED:
      // The stall can still make it right while the marketplace looks at it.
      return saidSeller && helpAskedAt ? (isAdmin ? ["GIVE_BACK", "REFUSE"] : ["GIVE_BACK"]) : [];
    default:
      return [];
  }
}

/** The last time that a stall told a buyer where to send something, so that nobody has to type it again. */
export const lastAddressOf = (storeId: string) =>
  ({
    where: { storeId, answeredBy: RefundDecider.SELLER, answer: { not: null }, status: { in: [ReturnStatus.ACCEPTED, ReturnStatus.SENT, ReturnStatus.REFUNDED] } },
    orderBy: { answeredAt: "desc" },
    select: { answer: true }
  }) as const satisfies Prisma.OrderReturnFindFirstArgs;

/** Why the marketplace has to look at a return: the buyer asked it to, or the stall keeps them waiting. A return is never in two of these. */
export function whyLookAtReturn(now = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY);

  return {
    ASKED_US: { answeredBy: RefundDecider.SELLER, helpAskedAt: { not: null }, status: { in: [ReturnStatus.REFUSED, ReturnStatus.REFUNDED] } },
    NO_ANSWER: { status: ReturnStatus.ASKED, createdAt: { lt: ago(ANSWER_DAYS) } },
    NO_MONEY: { status: ReturnStatus.SENT, sentAt: { lt: ago(DAYS_ON_THE_WAY_BACK) } }
  } satisfies Record<string, Prisma.OrderReturnWhereInput>;
}

export const needsMarketplace = (now?: Date) => ({ OR: Object.values(whyLookAtReturn(now)) }) satisfies Prisma.OrderReturnWhereInput;
