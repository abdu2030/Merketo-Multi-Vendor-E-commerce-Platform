import { DiscountKind } from "@prisma/client";
import { feeOn } from "../payouts/fee";
import { CheckoutSnapshot, paidForEach, priceOf, shareOut, soldForEach } from "./checkout-purchase";

const item = (storeId: string, unitPriceCents: number, quantity = 1) => ({ productId: "p", storeId, title: "Thing", image: null, unitPriceCents, quantity });
const delivery = (storeId: string, priceCents: number) => ({ storeId, priceCents, sendBy: "2026-12-28", arrivesFrom: "2026-12-30", arrivesTo: "2026-12-31" });
const order: CheckoutSnapshot = { cartId: "c", currency: "USD", shippingAddress: {}, items: [item("clay", 2800, 2), item("clay", 1999), item("loom", 4500)], deliveries: [delivery("clay", 600), delivery("loom", 850)] };
const code = (kind: DiscountKind, cents: number, storeId: string | null = null) => ({ codeId: "d", code: "FERN10", kind, storeId, cents });

describe("what someone paid for each thing", () => {
  it("is the price when there is no discount and no tax", () => {
    expect(paidForEach(order)).toEqual({ items: [5600, 1999, 4500], deliveries: [600, 850] });
    expect(paidForEach({ ...order, deliveries: undefined })).toEqual({ items: [5600, 1999, 4500], deliveries: [] });
  });

  it("is less with a discount, on whichever things the code is for", () => {
    expect(paidForEach({ ...order, discount: code("PERCENT", 760, "clay") })).toEqual({ items: [5040, 1799, 4500], deliveries: [600, 850] });
    expect(paidForEach({ ...order, discount: code("FREE_DELIVERY", 600, "clay") })).toEqual({ items: [5600, 1999, 4500], deliveries: [0, 850] });
    expect(paidForEach({ ...order, discount: code("AMOUNT", 1000) }).items).toEqual([5137, 1834, 4128]);
  });

  it("has the tax, on delivery only where that is taxed", () => {
    expect(paidForEach({ ...order, tax: { basisPoints: 1000, cents: 1210, onDelivery: false } })).toEqual({ items: [6160, 2199, 4950], deliveries: [600, 850] });
    expect(paidForEach({ ...order, tax: { basisPoints: 1000, cents: 1355, onDelivery: true } })).toEqual({ items: [6160, 2199, 4950], deliveries: [660, 935] });
  });

  it("always adds up to what was paid, and is never below nothing", () => {
    // The same numbers on every run.
    let seed = 7;
    const random = (most: number) => (seed = (seed * 48271) % 2147483647) % (most + 1);

    for (let run = 0; run < 2000; run++) {
      const stalls = ["clay", "loom", "tone"].slice(0, 1 + random(2));
      const items = Array.from({ length: 1 + random(5) }, () => item(stalls[random(stalls.length - 1)], 1 + random(20_000), 1 + random(3)));
      const deliveries = stalls.map((storeId) => delivery(storeId, random(3) * random(900)));
      const storeId = random(1) ? stalls[0] : null;
      const kind = (["PERCENT", "AMOUNT", "FREE_DELIVERY"] as const)[random(2)];
      const theirs = <Thing extends { storeId: string }>(things: Thing[]) => things.filter((thing) => !storeId || thing.storeId === storeId);
      const most = kind === "FREE_DELIVERY" ? theirs(deliveries).reduce((sum, { priceCents }) => sum + priceCents, 0) : theirs(items).reduce((sum, { quantity, unitPriceCents }) => sum + quantity * unitPriceCents, 0);
      const discount = code(kind, kind === "FREE_DELIVERY" ? most : random(most), storeId);
      const { discountCents, shippingCents, subtotalCents } = priceOf({ ...order, items, deliveries, discount });
      const onDelivery = Boolean(random(1));
      const taxed = subtotalCents + (onDelivery ? shippingCents : 0) - (kind === "FREE_DELIVERY" && !onDelivery ? 0 : discountCents);
      const purchase = { ...order, items, deliveries, discount, tax: { basisPoints: 1550, cents: Math.round(taxed * 0.155), onDelivery } };
      const paid = paidForEach(purchase);
      const all = [...paid.items, ...paid.deliveries];

      expect([all.reduce((sum, cents) => sum + cents, 0), all.every((cents) => Number.isInteger(cents) && cents >= 0)]).toEqual([priceOf(purchase).totalCents, true]);
    }
  });
});

describe("what a stall gets for each thing", () => {
  const prices = { items: [5600, 1999, 4500], deliveries: [600, 850] };

  it("is the price, less a discount that the stall itself gives", () => {
    expect(soldForEach(order)).toEqual(prices);
    expect(soldForEach({ ...order, discount: code("PERCENT", 760, "clay") })).toEqual({ items: [5040, 1799, 4500], deliveries: [600, 850] });
    expect(soldForEach({ ...order, discount: code("FREE_DELIVERY", 600, "clay") })).toEqual({ items: [5600, 1999, 4500], deliveries: [0, 850] });
  });

  it("isn't less when the marketplace pays for the discount, and isn't more with tax", () => {
    expect(soldForEach({ ...order, discount: code("AMOUNT", 1000), tax: { basisPoints: 1000, cents: 1255, onDelivery: true } })).toEqual(prices);
    expect(soldForEach({ ...order, discount: code("FREE_DELIVERY", 1450) })).toEqual(prices);
  });

  it("has a fee of ten percent, to the nearest cent", () => {
    expect([5040, 1799, 4, 5, 0].map(feeOn)).toEqual([504, 180, 0, 1, 0]);
  });
});

it("shares an amount without losing a cent", () => {
  expect(shareOut(100, [1, 1, 1])).toEqual([34, 33, 33]);
  expect(shareOut(5, [0, 10, 30])).toEqual([0, 1, 4]);
  expect(shareOut(0, [5, 5])).toEqual([0, 0]);
  expect(shareOut(0, [])).toEqual([]);
});
