import { OrderStatus, RefundDecider, ReturnStatus } from "@prisma/client";
import { fridayFrom, lastFriday, nextFriday, readyFrom } from "./when";

type Order = Parameters<typeof readyFrom>[0];

const at = (day: string) => new Date(`${day}T15:00:00Z`);
const line = (payoutId: string | null = null) => ({ id: "line", itemsCents: 1000, deliveryCents: 0, feeCents: 100, payoutId });
const delivered = (day: string) => ({ sellerFulfillmentStatus: OrderStatus.DELIVERED, sentAt: at("2026-12-02"), deliveredAt: at(day), buyerGotItAt: null as Date | null });
const item = (sellerFulfillmentStatus: OrderStatus, sentAt: string | null = null) => ({ sellerFulfillmentStatus, sentAt: sentAt ? at(sentAt) : null, deliveredAt: null, buyerGotItAt: null });
const order = (more: Partial<Order> = {}): Order => ({ placedAt: at("2026-12-01"), items: [delivered("2026-12-10")], deliveries: [{ sendBy: new Date("2026-12-04"), arrivesFrom: new Date("2026-12-07"), arrivesTo: new Date("2026-12-09") }], returns: [], balanceLines: [line()], ...more });
const asked = (status: ReturnStatus, more = {}) => ({ status, answeredBy: null, helpAskedAt: null, ...more });

describe("the day that a stall is paid", () => {
  it("is a Friday, counted from the start of the day in London", () => {
    expect(["2026-12-31", "2027-01-01", "2027-01-02"].map(fridayFrom)).toEqual(["2027-01-01", "2027-01-01", "2027-01-08"]);

    for (const [moment, last, next] of [
      ["2027-01-07T23:59:59Z", "2027-01-01", "2027-01-08"],
      ["2027-01-08T00:00:00Z", "2027-01-08", "2027-01-15"],
      ["2027-01-08T23:59:59Z", "2027-01-08", "2027-01-15"],
      ["2027-01-09T00:00:00Z", "2027-01-08", "2027-01-15"]
    ]) {
      expect([lastFriday(new Date(moment)), nextFriday(new Date(moment))]).toEqual([last, next]);
    }
  });

  it("comes a week after the last thing arrived", () => {
    expect(readyFrom(order())).toEqual({ day: "2026-12-17" });
    expect(readyFrom(order({ items: [delivered("2026-12-10"), delivered("2026-12-14"), item(OrderStatus.CANCELLED)] }))).toEqual({ day: "2026-12-21" });
  });

  it("doesn't come sooner when a stall says that it arrived before the promised days", () => {
    expect(readyFrom(order({ items: [delivered("2026-12-03")] }))).toEqual({ day: "2026-12-14" });
    expect(readyFrom(order({ items: [delivered("2026-12-03")], deliveries: [] }))).toEqual({ day: "2026-12-10" });
    // The stall said that it was there, and the buyer had it later.
    expect(readyFrom(order({ items: [{ ...delivered("2026-12-10"), buyerGotItAt: at("2026-12-16") }] }))).toEqual({ day: "2026-12-23" });
    // It left on a Tuesday, 2 working days late, so it can't be there on that day.
    expect(readyFrom(order({ items: [{ ...delivered("2026-12-08"), sentAt: at("2026-12-08") }] }))).toEqual({ day: "2026-12-16" });
  });

  it("goes by the promised day when nobody said that it arrived", () => {
    const sent = [item(OrderStatus.SHIPPED, "2026-12-03")];

    expect(readyFrom(order({ items: sent }))).toEqual({ day: "2026-12-16" });
    // It left 10 working days late, or nobody promised a day.
    expect(readyFrom(order({ items: [item(OrderStatus.SHIPPED, "2026-12-20")] }))).toEqual({ day: "2026-12-30" });
    expect(readyFrom(order({ items: sent, deliveries: [] }))).toEqual({ day: "2026-12-24" });
  });

  it("isn't known before everything is sent, or while a buyer may get their money back", () => {
    expect(readyFrom(order({ items: [delivered("2026-12-10"), item(OrderStatus.PROCESSING)] }))).toEqual({ waitsFor: "SENDING" });

    for (const status of [ReturnStatus.ASKED, ReturnStatus.ACCEPTED, ReturnStatus.SENT]) {
      expect(readyFrom(order({ returns: [asked(status)] }))).toEqual({ waitsFor: "RETURN" });
    }

    const helped = (answeredBy: RefundDecider) => order({ returns: [asked(ReturnStatus.REFUSED, { answeredBy, helpAskedAt: at("2026-12-12") })] });

    expect(readyFrom(helped(RefundDecider.SELLER))).toEqual({ waitsFor: "RETURN" });
    expect(readyFrom(helped(RefundDecider.ADMIN))).toEqual({ day: "2026-12-17" });
    expect(readyFrom(order({ returns: [asked(ReturnStatus.REFUSED, { answeredBy: RefundDecider.SELLER }), asked(ReturnStatus.WITHDRAWN)] }))).toEqual({ day: "2026-12-17" });
  });

  it("doesn't wait when the stall already has the money, or when nothing is left of the order", () => {
    expect(readyFrom(order({ items: [item(OrderStatus.CANCELLED), item(OrderStatus.REFUNDED)] }))).toEqual({ day: "2026-12-01" });
    expect(readyFrom(order({ returns: [asked(ReturnStatus.ASKED)], balanceLines: [line("paid"), line()] }))).toEqual({ day: "2026-12-01" });
  });
});
