import { DiscountKind, OrderStatus } from "@prisma/client";
import { CheckoutSnapshot, paidForEach, soldForEach } from "../checkout/checkout-purchase";
import { soldFor } from "./sold-for";

type Buying = { cents: number; kind: DiscountKind; storeId: string | null };

/** An order of two mugs and a bowl from one stall and a rug from another, saved the way that the checkout does it. */
function buy({ basisPoints = 0, discount }: { basisPoints?: number; discount?: Buying } = {}) {
  const item = (storeId: string, unitPriceCents: number, quantity = 1) => ({ productId: "p", storeId, title: "Thing", image: null, unitPriceCents, quantity });
  const items = [item("clay", 2800, 2), item("clay", 1999), item("loom", 4500)];
  const deliveries = [{ storeId: "clay", priceCents: 600, sendBy: "2026-12-28", arrivesFrom: "2026-12-30", arrivesTo: "2026-12-31" }];
  const isOffItems = discount && discount.kind !== DiscountKind.FREE_DELIVERY;
  const taxed = 12_099 - (isOffItems ? discount.cents : 0);
  const snapshot: CheckoutSnapshot = {
    cartId: "c", currency: "USD", shippingAddress: {}, items, deliveries,
    ...(discount ? { discount: { codeId: "d", code: "FERN10", ...discount } } : {}),
    ...(basisPoints ? { tax: { basisPoints, cents: Math.round((taxed * basisPoints) / 10_000), onDelivery: false } } : {})
  };
  const paid = paidForEach(snapshot);
  const sold = soldForEach(snapshot);

  return {
    deliveries: [{ storeId: "clay", priceCents: 600, paidCents: paid.deliveries[0], earnedCents: sold.deliveries[0] }],
    items: items.map(({ quantity, storeId, unitPriceCents }, index) => ({
      id: ["mugs", "bowl", "rug"][index], storeId, totalCents: quantity * unitPriceCents, paidCents: paid.items[index] as number | null,
      soldCents: sold.items[index] as number | null, feeCents: 0, sellerFulfillmentStatus: OrderStatus.PAID as OrderStatus
    })),
    refunds: [] as { storeId: string; amountCents: number; lines: { orderItemId: string | null; amountCents: number }[] }[]
  };
}

const giveBack = (orderItemId: string | null, amountCents: number, storeId = "clay") => ({ storeId, amountCents, lines: [{ orderItemId, amountCents }] });

describe("what a stall sold in an order", () => {
  it("is the prices of its own things, without delivery and tax", () => {
    expect([soldFor(buy(), "clay"), soldFor(buy(), "loom")]).toEqual([7599, 4500]);
    expect(soldFor(buy({ basisPoints: 1550 }), "clay")).toBe(7599);
  });

  it("is less with the stall's own code, to the cent", () => {
    const own = { cents: 760, kind: DiscountKind.PERCENT, storeId: "clay" };

    expect([soldFor(buy({ discount: own }), "clay"), soldFor(buy({ discount: own }), "loom")]).toEqual([6839, 4500]);

    // Tax on the things can be more than what the code took off.
    for (const basisPoints of [100, 825, 1550, 2700]) {
      expect(soldFor(buy({ basisPoints, discount: own }), "clay")).toBe(6839);
      expect(soldFor(buy({ basisPoints, discount: { ...own, cents: 76 } }), "clay")).toBe(7523);
    }
  });

  it("stays the same with a code for free delivery, or one that the marketplace pays for", () => {
    for (const basisPoints of [0, 1550]) {
      expect(soldFor(buy({ basisPoints, discount: { cents: 600, kind: DiscountKind.FREE_DELIVERY, storeId: "clay" } }), "clay")).toBe(7599);
      expect(soldFor(buy({ basisPoints, discount: { cents: 5000, kind: DiscountKind.AMOUNT, storeId: null } }), "clay")).toBe(7599);
    }
  });

  it("goes down with what went back for the things, not for their delivery", () => {
    const order = buy({ basisPoints: 1000 });
    const [mugs] = order.items;

    // Half of what the buyer paid for the mugs, with its tax.
    order.refunds = [giveBack("mugs", mugs.paidCents! / 2), giveBack(null, 600), giveBack("rug", 4500, "loom")];
    expect(soldFor(order, "clay")).toBe(2800 + 1999);
  });

  it("leaves out what was cancelled or refunded, also from before we kept refunds", () => {
    const order = buy();
    order.items[0].sellerFulfillmentStatus = OrderStatus.CANCELLED;
    expect(soldFor(order, "clay")).toBe(1999);

    order.items[1].sellerFulfillmentStatus = OrderStatus.REFUNDED;
    expect(soldFor(order, "clay")).toBeNull();
    expect(soldFor(order, "loom")).toBe(4500);
  });

  it("reads an order from before we kept what was paid", () => {
    const order = buy();
    order.items.forEach((item) => Object.assign(item, { paidCents: null, soldCents: null }));

    expect(soldFor(order, "clay")).toBe(7599);
  });

  it("counts something that the marketplace gave away as sold", () => {
    const order = buy({ discount: { cents: 12_099, kind: DiscountKind.AMOUNT, storeId: null } });

    expect([order.items[0].paidCents, soldFor(order, "clay")]).toEqual([0, 7599]);
  });
});
