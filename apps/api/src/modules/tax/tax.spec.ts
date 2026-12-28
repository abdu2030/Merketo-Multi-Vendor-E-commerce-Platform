import { workOutTax } from "./tax";

const items = [
  { quantity: 2, product: { priceCents: 2000 } },
  { quantity: 1, product: { priceCents: 5999 } }
];
const order = { items, deliveries: [{ priceCents: 600 }, { priceCents: 850 }] };
const tax = (basisPoints: number, onDelivery: boolean, discount?: { cents: number; kind: "PERCENT" | "AMOUNT" | "FREE_DELIVERY" }) =>
  workOutTax({ country: "ET", basisPoints, onDelivery }, { ...order, discount })?.cents;

describe("working out the tax", () => {
  it("is nothing when the country has none", () => {
    expect(workOutTax(null, order)).toBeUndefined();
  });

  it("counts the items, and delivery only where that is taxed", () => {
    // 99.99 and 14.50 at 15%.
    expect(tax(1500, false)).toBe(1500);
    expect(tax(1500, true)).toBe(1717);
  });

  it("is lower with a discount, on whichever part the discount is for", () => {
    expect(tax(1500, false, { cents: 999, kind: "AMOUNT" })).toBe(1350);
    expect(tax(1500, true, { cents: 999, kind: "PERCENT" })).toBe(1568);
    expect(tax(1500, true, { cents: 1450, kind: "FREE_DELIVERY" })).toBe(1500);
    // Delivery isn't taxed here, so making it free changes nothing.
    expect(tax(1500, false, { cents: 1450, kind: "FREE_DELIVERY" })).toBe(1500);
  });

  it("rounds once, half a cent up", () => {
    const cents = (priceCents: number, basisPoints: number) =>
      workOutTax({ country: "ET", basisPoints, onDelivery: false }, { items: [{ quantity: 1, product: { priceCents } }], deliveries: [] })?.cents;

    expect(cents(150, 100)).toBe(2);
    expect(cents(149, 100)).toBe(1);
    expect(cents(10_000, 1)).toBe(1);
    expect(cents(3333, 1550)).toBe(517);
  });
});
