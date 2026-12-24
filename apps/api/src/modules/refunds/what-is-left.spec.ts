import { OrderStatus } from "@prisma/client";
import { closedStatus, statusOfOrder } from "../orders/order-status";
import { cancellableAt, leftWithStall, RefundableOrder } from "./what-is-left";

const thing = (id: string, storeId: string, paidCents: number | null, sellerFulfillmentStatus: OrderStatus = "PAID") => ({ id, storeId, paidCents, totalCents: 5000, sellerFulfillmentStatus });
const order: RefundableOrder = {
  items: [thing("pot", "clay", 4500), thing("vase", "clay", 1800), thing("rug", "loom", null)],
  deliveries: [{ storeId: "clay", priceCents: 600, paidCents: 690 }, { storeId: "loom", priceCents: 850, paidCents: null }],
  refunds: []
};
const refund = (storeId: string, ...lines: [string | null, number][]) => ({ storeId, amountCents: 0, lines: lines.map(([orderItemId, amountCents]) => ({ orderItemId, amountCents })) });

describe("what a buyer can still get back", () => {
  it("is what they really paid, or the price where we didn't keep that yet", () => {
    expect(leftWithStall(order, "clay")).toMatchObject({ deliveryLeftCents: 690, leftCents: 6990, items: [{ id: "pot", leftCents: 4500 }, { id: "vase", leftCents: 1800 }] });
    expect(leftWithStall(order, "loom")).toMatchObject({ deliveryLeftCents: 850, leftCents: 5850 });
    expect(leftWithStall(order, "other").leftCents).toBe(0);
  });

  it("is less after every refund, and only for the stall that gave it", () => {
    const refunds = [refund("clay", ["pot", 1000], [null, 90]), refund("clay", ["pot", 500]), refund("loom", [null, 850])];

    expect(leftWithStall({ ...order, refunds }, "clay")).toMatchObject({ deliveryLeftCents: 600, leftCents: 5400, items: [{ leftCents: 3000 }, { leftCents: 1800 }] });
    expect(leftWithStall({ ...order, refunds }, "loom")).toMatchObject({ deliveryLeftCents: 0, leftCents: 5000 });
  });
});

describe("what a buyer can cancel", () => {
  const withStatuses = (pot: OrderStatus, vase: OrderStatus) => ({ ...order, items: [thing("pot", "clay", 4500, pot), thing("vase", "clay", 1800, vase)] });

  it("is everything a stall hasn't sent, with the delivery", () => {
    expect(cancellableAt(withStatuses("PAID", "PROCESSING"), "clay")).toEqual({ items: [{ itemId: "pot", amountCents: 4500 }, { itemId: "vase", amountCents: 1800 }], deliveryCents: 690, amountCents: 6990 });
    expect(cancellableAt(withStatuses("CANCELLED", "PAID"), "clay")).toMatchObject({ items: [{ itemId: "vase" }], deliveryCents: 690 });
  });

  it("leaves out the delivery once the stall has sent something", () => {
    for (const sent of ["SHIPPED", "DELIVERED", "REFUNDED"] as const) {
      expect(cancellableAt(withStatuses(sent, "PAID"), "clay")).toEqual({ items: [{ itemId: "vase", amountCents: 1800 }], deliveryCents: 0, amountCents: 1800 });
    }
  });

  it("is nothing when everything was sent or cancelled", () => {
    expect(cancellableAt(withStatuses("SHIPPED", "CANCELLED"), "clay")).toBeNull();
    expect(cancellableAt(withStatuses("DELIVERED", "REFUNDED"), "clay")).toBeNull();
    expect(cancellableAt(order, "other")).toBeNull();
  });
});

it("an order is as far as the things that are still on", () => {
  const cases: [OrderStatus[], OrderStatus][] = [
    [["PAID", "CANCELLED"], "PAID"],
    [["DELIVERED", "CANCELLED"], "DELIVERED"],
    [["DELIVERED", "REFUNDED", "SHIPPED"], "SHIPPED"],
    [["DELIVERED", "PAID"], "PAID"],
    [["PROCESSING", "PAID"], "PROCESSING"],
    [["CANCELLED", "CANCELLED"], "CANCELLED"],
    [["CANCELLED", "REFUNDED"], "REFUNDED"],
    [[], "PAID"]
  ];

  expect(cases.map(([statuses]) => statusOfOrder(statuses))).toEqual(cases.map(([, status]) => status));
  expect((["PAID", "PROCESSING", "SHIPPED", "DELIVERED"] as const).map(closedStatus)).toEqual(["CANCELLED", "CANCELLED", "REFUNDED", "REFUNDED"]);
});
