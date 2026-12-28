import { OrderStatus } from "@prisma/client";
import { amountOf, keptBy } from "./balance";

const item = (id: string, soldCents: number | null, more = {}) => ({ id, storeId: "clay", totalCents: soldCents ?? 1000, paidCents: soldCents, soldCents, feeCents: soldCents && soldCents / 10, sellerFulfillmentStatus: OrderStatus.DELIVERED as OrderStatus, ...more });
const delivery = (more = {}) => ({ storeId: "clay", priceCents: 600, paidCents: 600, earnedCents: 600, ...more });
const refund = (lines: Record<string, number>, storeId = "clay") => ({
  storeId,
  amountCents: 0,
  lines: Object.entries(lines).map(([id, amountCents]) => ({ orderItemId: id === "delivery" ? null : id, amountCents }))
});
const closed = { sellerFulfillmentStatus: OrderStatus.REFUNDED };
const cancelled = { sellerFulfillmentStatus: OrderStatus.CANCELLED };

describe("what a stall keeps of an order", () => {
  it("is everything it sold and its delivery, less our fee, and nothing of another stall", () => {
    const kept = keptBy({ items: [item("mug", 2000), item("bowl", 3000), item("rug", 9000, { storeId: "loom" })], deliveries: [delivery(), delivery({ storeId: "loom" })], refunds: [refund({ rug: 9000 }, "loom")] }, "clay");

    expect(kept).toEqual({ itemsCents: 5000, deliveryCents: 600, feeCents: 500 });
    expect(amountOf(kept)).toBe(5100);
  });

  it("shrinks by the same part as what the buyer keeps paying, however much of it was tax or our discount", () => {
    // Sold for $50.00. We took $10.00 off, and with 15% tax the buyer paid $46.00.
    const mug = item("mug", 5000, { paidCents: 4600 });

    expect(keptBy({ items: [mug], deliveries: [], refunds: [refund({ mug: 1150 })] }, "clay")).toEqual({ itemsCents: 3750, deliveryCents: 0, feeCents: 375 });
    expect(keptBy({ items: [{ ...mug, ...closed }], deliveries: [], refunds: [refund({ mug: 4600 })] }, "clay")).toEqual({ itemsCents: 0, deliveryCents: 0, feeCents: 0 });
  });

  it("has the delivery for as long as something was sent, also when we paid for it", () => {
    const free = delivery({ paidCents: 0 });

    expect(keptBy({ items: [item("mug", 2000, closed)], deliveries: [free], refunds: [refund({ mug: 2000 })] }, "clay").deliveryCents).toBe(600);
    expect(keptBy({ items: [item("mug", 2000, cancelled)], deliveries: [free], refunds: [refund({ mug: 2000 })] }, "clay").deliveryCents).toBe(0);
    expect(keptBy({ items: [item("mug", 2000)], deliveries: [delivery()], refunds: [refund({ delivery: 150 })] }, "clay").deliveryCents).toBe(450);
    expect(keptBy({ items: [item("mug", 2000)], deliveries: [delivery({ earnedCents: 0, paidCents: 0 })], refunds: [] }, "clay").deliveryCents).toBe(0);
  });

  it("is nothing for something that was free and then cancelled", () => {
    expect(amountOf(keptBy({ items: [item("mug", 2000, { paidCents: 0, ...cancelled })], deliveries: [], refunds: [] }, "clay"))).toBe(0);
  });
});
