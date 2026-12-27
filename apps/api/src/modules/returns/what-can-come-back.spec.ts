import { OrderStatus, ReturnReason, ReturnStatus } from "@prisma/client";
import { leftWithStall } from "../refunds/what-is-left";
import { answersFor, canAskForHelp, priceReturn, refundedCents, returnableAt, whatIsMissing } from "./what-can-come-back";

type Order = Parameters<typeof returnableAt>[0];

const day = (value: string) => new Date(value + "T12:00:00Z");
const now = day("2026-12-24");
const thing = (id: string, changed: Partial<Order["items"][number]> = {}): Order["items"][number] => ({
  id, storeId: "clay", quantity: 1, totalCents: 5000, paidCents: 4500, sellerFulfillmentStatus: OrderStatus.DELIVERED, sentAt: day("2026-12-08"), deliveredAt: day("2026-12-10"), buyerGotItAt: null, ...changed
});
const orderOf = (items: Order["items"], more: Partial<Order> = {}): Order => ({
  placedAt: day("2026-12-01"), items, refunds: [], returns: [], deliveries: [{ storeId: "clay", priceCents: 600, paidCents: 690, sendBy: day("2026-12-08"), arrivesFrom: day("2026-12-10"), arrivesTo: day("2026-12-12") }], ...more
});
const asked = (orderItemId: string, quantity: number, status: ReturnStatus = "ASKED", deliveryCents = 0, amountCents = 1) => ({ storeId: "clay", status, deliveryCents, items: [{ orderItemId, quantity, amountCents }] });
const itemsLeft = (order: Order) => returnableAt(order, "clay", now)?.items.map(({ itemId }) => itemId);

describe("what a buyer can return", () => {
  it("is what was sent, until 30 days after it arrived", () => {
    const on = (date: string) => returnableAt(orderOf([thing("pot")]), "clay", day(date))?.items[0].until;

    expect(on("2027-01-09")).toBe("2027-01-09");
    expect(on("2027-01-10")).toBeUndefined();
    expect(itemsLeft(orderOf([thing("pot", { sellerFulfillmentStatus: "PROCESSING", sentAt: null, deliveredAt: null })]))).toBeUndefined();
    // Nobody said that it arrived, so the days haven't begun.
    expect(returnableAt(orderOf([thing("pot", { sellerFulfillmentStatus: "SHIPPED", deliveredAt: null })]), "clay", day("2028-01-01"))?.items[0].until).toBeNull();
    // Older orders have no date for it, so the last day that the stall promised counts.
    expect(returnableAt(orderOf([thing("pot", { sentAt: null, deliveredAt: null })]), "clay", now)?.items[0].until).toBe("2027-01-11");
  });

  it("leaves out what was asked for before, except when the buyer kept it after all", () => {
    expect(itemsLeft(orderOf([thing("pot"), thing("vase")], { returns: [asked("pot", 1)] }))).toEqual(["vase"]);
    expect(itemsLeft(orderOf([thing("pot")], { returns: [asked("pot", 1, "REFUSED")] }))).toBeUndefined();
    expect(itemsLeft(orderOf([thing("pot", { sellerFulfillmentStatus: "REFUNDED" })]))).toBeUndefined();
    expect(returnableAt(orderOf([thing("pot")]), "another stall", now)).toBeNull();
  });

  it("splits what the buyer paid over the pieces, to the cent", () => {
    const cups = thing("cup", { quantity: 3, paidCents: 1000 });

    expect(returnableAt(orderOf([cups]), "clay", now)?.items[0].amountsCents).toEqual([333, 667, 1000]);
    expect(returnableAt(orderOf([cups], { returns: [asked("cup", 1)] }), "clay", now)?.items[0].amountsCents).toEqual([334, 667]);
    // Never more than what is still left to give back.
    const refunds = [{ storeId: "clay", amountCents: 900, lines: [{ orderItemId: "cup", amountCents: 900 }] }];
    expect(returnableAt(orderOf([cups], { refunds }), "clay", now)?.items[0].amountsCents).toEqual([100, 100, 100]);
    // Nor what another return already promises, unless the stall said no to that.
    expect(returnableAt(orderOf([cups], { refunds, returns: [asked("cup", 1, "SENT", 0, 60)] }), "clay", now)?.items[0].amountsCents).toEqual([40, 40]);
    expect(returnableAt(orderOf([cups], { refunds, returns: [asked("cup", 1, "SENT", 0, 100)] }), "clay", now)).toBeNull();
    expect(returnableAt(orderOf([cups], { refunds, returns: [asked("cup", 1, "REFUSED", 0, 60)] }), "clay", now)?.items[0].amountsCents).toEqual([100, 100]);
    // Keeping one after all and asking again can't add up to a cent more.
    expect(returnableAt(orderOf([cups], { returns: [asked("cup", 1, "ASKED", 0, 334), asked("cup", 1, "ASKED", 0, 334)] }), "clay", now)?.items[0].amountsCents).toEqual([332]);
  });

  it("includes the delivery when the stall is to blame and the buyer keeps nothing", () => {
    const price = (order: Order, reason: ReturnReason, ...chosen: [string, number][]) =>
      priceReturn(returnableAt(order, "clay", now)!, chosen.map(([itemId, quantity]) => ({ itemId, quantity })), reason);
    const two = orderOf([thing("pot"), thing("cup", { quantity: 2 })]);

    expect(price(two, "FAULTY", ["pot", 1], ["cup", 2])).toMatchObject({ amountCents: 9690, deliveryCents: 690 });
    expect(price(two, "CHANGED_MIND", ["pot", 1], ["cup", 2])).toMatchObject({ amountCents: 9000, deliveryCents: 0 });
    expect(price(two, "FAULTY", ["pot", 1], ["cup", 1])).toMatchObject({ amountCents: 6750, deliveryCents: 0 });
    // Something else still has to come, or is too old to return.
    expect(price(orderOf([thing("pot"), thing("vase", { sellerFulfillmentStatus: "PAID" })]), "FAULTY", ["pot", 1])).toMatchObject({ deliveryCents: 0 });
    // It was promised before, or the stall didn't take back the rest.
    expect(price(orderOf([thing("pot"), thing("vase")], { returns: [asked("vase", 1, "SENT", 690)] }), "FAULTY", ["pot", 1])).toMatchObject({ deliveryCents: 0 });
    expect(price(orderOf([thing("pot"), thing("vase")], { returns: [asked("vase", 1, "REFUSED")] }), "FAULTY", ["pot", 1])).toMatchObject({ deliveryCents: 0 });
  });

  it("may never have come once its last day is over, or when the stall says that it is there", () => {
    const sent = (sentAt: string | null) => thing("pot", { sellerFulfillmentStatus: "SHIPPED", sentAt: sentAt ? day(sentAt) : null, deliveredAt: null });
    const canBeMissing = (item: Order["items"][number], on: string, more: Partial<Order> = {}) => returnableAt(orderOf([item], more), "clay", day(on))?.items[0].canBeMissing;

    expect(["2026-12-12", "2026-12-13"].map((on) => canBeMissing(sent("2026-12-08"), on))).toEqual([false, true]);
    // It left 4 working days late.
    expect(["2026-12-17", "2026-12-18"].map((on) => canBeMissing(sent("2026-12-14"), on))).toEqual([false, true]);
    // The stall promised no days, and an older order doesn't say when it left.
    expect(["2026-12-22", "2026-12-23"].map((on) => canBeMissing(sent("2026-12-08"), on, { deliveries: [] }))).toEqual([false, true]);
    expect(["2026-12-15", "2026-12-16"].map((on) => canBeMissing(sent(null), on, { deliveries: [] }))).toEqual([false, true]);
    expect(canBeMissing(thing("pot"), "2026-12-10")).toBe(true);
  });

  it("isn't missing again once the buyer has it, and can come back for 30 days from then", () => {
    const later = thing("pot", { sellerFulfillmentStatus: "SHIPPED", deliveredAt: null, buyerGotItAt: day("2026-12-20") });
    const offer = returnableAt(orderOf([later, thing("vase")]), "clay", now)!;
    const price = (reason: ReturnReason, ...itemIds: string[]) => priceReturn(offer, itemIds.map((itemId) => ({ itemId, quantity: 1 })), reason)?.amountCents;

    expect(offer.items.map(({ canBeMissing, itemId, until }) => [itemId, until, canBeMissing])).toEqual([["pot", "2027-01-19", false], ["vase", "2027-01-09", true]]);
    expect([price("NOT_ARRIVED", "pot"), price("NOT_ARRIVED", "pot", "vase"), price("NOT_ARRIVED", "vase"), price("FAULTY", "pot", "vase")]).toEqual([undefined, undefined, 4500, 9690]);
    expect(itemsLeft(orderOf([{ ...later, buyerGotItAt: day("2026-11-23") }]))).toBeUndefined();
  });

  it("has no price for what isn't on offer", () => {
    const offer = returnableAt(orderOf([thing("cup", { quantity: 2 })]), "clay", now)!;

    for (const chosen of [[], [["cup", 3]], [["cup", 0]], [["pot", 1]], [["cup", 1], ["cup", 1]]] as [string, number][][]) {
      expect(priceReturn(offer, chosen.map(([itemId, quantity]) => ({ itemId, quantity })), "FAULTY")).toBeNull();
    }
  });
});

it("lets the marketplace have the last word", () => {
  const answers = (status: ReturnStatus, answeredBy: "SELLER" | "ADMIN" | null = null, helpAskedAt: Date | null = null) =>
    (["SELLER", "ADMIN"] as const).map((by) => answersFor(by, { answeredAt, answeredBy, helpAskedAt, reason, status }, now).join());
  let answeredAt = day("2026-12-10");
  let reason: ReturnReason = "FAULTY";

  expect(answers("ASKED")).toEqual(["SEND_BACK,GIVE_BACK,REFUSE", "SEND_BACK,GIVE_BACK,REFUSE"]);
  expect(answers("ACCEPTED", "SELLER")).toEqual(["GIVE_BACK,REFUSE", "GIVE_BACK,REFUSE"]);
  expect(answers("ACCEPTED", "ADMIN")).toEqual(["GIVE_BACK", "GIVE_BACK,REFUSE"]);
  // The buyer had 14 days to send it.
  answeredAt = day("2026-12-09");
  expect(answers("ACCEPTED", "ADMIN")).toEqual(["GIVE_BACK,REFUSE", "GIVE_BACK,REFUSE"]);
  expect(answers("SENT", "ADMIN")).toEqual(["GIVE_BACK,REFUSE", "GIVE_BACK,REFUSE"]);
  expect(answers("REFUSED", "SELLER", now)).toEqual(["SEND_BACK,GIVE_BACK", "SEND_BACK,GIVE_BACK,REFUSE"]);
  expect(answers("REFUSED", "ADMIN", now)).toEqual(["", "SEND_BACK,GIVE_BACK"]);
  expect(answers("REFUNDED", "SELLER")).toEqual(["", ""]);
  expect(answers("REFUNDED", "SELLER", now)).toEqual(["GIVE_BACK", "GIVE_BACK,REFUSE"]);
  expect(answers("REFUNDED", "ADMIN", now)).toEqual(["", ""]);
  expect(answers("WITHDRAWN")).toEqual(["", ""]);
  // Nobody can send back what never came.
  reason = "NOT_ARRIVED";
  expect(answers("ASKED")).toEqual(["GIVE_BACK,REFUSE", "GIVE_BACK,REFUSE"]);
  expect(answers("REFUSED", "SELLER", now)).toEqual(["GIVE_BACK", "GIVE_BACK,REFUSE"]);
});

it("lets a buyer ask the marketplace once, when the stall said no or gave back less than promised", () => {
  const ended: Parameters<typeof canAskForHelp>[0] = { answeredBy: "SELLER", deliveryCents: 690, helpAskedAt: null, items: [{ orderItemId: "pot", quantity: 1, amountCents: 4500 }], refunds: [], status: "REFUSED" };
  // The money that went back is for the pot first, and then for the delivery.
  const linesOf = (cents: number) => [{ orderItemId: "pot", amountCents: Math.min(cents, 4500) }, { orderItemId: null, amountCents: Math.max(0, cents - 4500) }];
  const leftAfter = (cents: number, order = orderOf([thing("pot")])) => leftWithStall({ ...order, refunds: [{ storeId: "clay", amountCents: cents, lines: linesOf(cents) }] }, "clay");
  const refunded = (cents: number) => canAskForHelp({ ...ended, status: "REFUNDED", refunds: [{ lines: linesOf(cents) }] }, leftAfter(cents));

  expect(canAskForHelp(ended, leftAfter(0))).toBe(true);
  expect(canAskForHelp({ ...ended, helpAskedAt: now }, leftAfter(0))).toBe(false);
  expect(canAskForHelp({ ...ended, answeredBy: "ADMIN" }, leftAfter(0))).toBe(false);
  expect(canAskForHelp({ ...ended, status: "ACCEPTED" }, leftAfter(0))).toBe(false);
  expect([refunded(4500), refunded(5189), refunded(5190)]).toEqual([true, true, false]);
  // It also counts when nobody said which return the money was for.
  expect([0, 1000, 4500, 5190].map((cents) => whatIsMissing(ended, leftAfter(cents)).totalCents)).toEqual([5190, 4190, 690, 0]);
  expect(whatIsMissing({ ...ended, deliveryCents: 0 }, leftAfter(4500, orderOf([thing("pot"), thing("vase")]))).totalCents).toBe(0);
});

it("never counts money for one thing as money for another", () => {
  const cups = { deliveryCents: 690, items: [{ orderItemId: "cup", quantity: 1, amountCents: 1000 }] };
  const refund = (lines: { orderItemId: string | null; amountCents: number }[]) => {
    const one = { ...cups, refunds: [{ lines }] };
    const order = orderOf([thing("cup", { quantity: 2, paidCents: 2000 }), thing("mug", { paidCents: 3000 })], { refunds: [{ storeId: "clay", amountCents: 0, lines }] });
    const { deliveryCents, items, totalCents } = whatIsMissing(one, leftWithStall(order, "clay"));

    return [items[0].amountCents, deliveryCents, totalCents, refundedCents(one)];
  };

  // The other cup still has money left, but this one is paid.
  expect(refund([{ orderItemId: "cup", amountCents: 1000 }])).toEqual([0, 690, 690, 1000]);
  // The mug is in another return.
  expect(refund([{ orderItemId: "cup", amountCents: 400 }, { orderItemId: "mug", amountCents: 3000 }])).toEqual([600, 690, 1290, 400]);
  expect(refund([{ orderItemId: "cup", amountCents: 1200 }, { orderItemId: null, amountCents: 690 }])).toEqual([0, 0, 0, 1890]);
});
