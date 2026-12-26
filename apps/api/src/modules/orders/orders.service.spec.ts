import { OrdersService } from "./orders.service";

describe("OrdersService", () => {
  it("lists only orders owned by the authenticated buyer", async () => {
    const prisma = {
      order: {
        findMany: jest.fn().mockResolvedValue([buildBuyerOrder()])
      }
    };
    const service = new OrdersService(prisma as never);

    const result = await service.listBuyerOrders("buyer_1");

    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { buyerId: "buyer_1" },
      orderBy: { placedAt: "desc" }
    }));
    expect(result.total).toBe(1);
    expect(result.orders[0]).toMatchObject({
      id: "order_1",
      orderNumber: "ORD-TEST",
      itemCount: 1,
      totals: {
        totalCents: 2500,
        currency: "USD"
      }
    });
  });

  it("loads order detail by buyer id and order id", async () => {
    const prisma = {
      order: {
        findFirst: jest.fn().mockResolvedValue({
          ...buildBuyerOrder(),
          shippingAddress: { line1: "123 Market Street" },
          refunds: [{ id: "refund_1", storeId: "store_1", amountCents: 500, reason: "A scratch", lines: [{ orderItemId: "order_item_1", amountCents: 500 }] }],
          returns: [],
          deliveries: [{ storeId: "store_1", priceCents: 600, paidCents: 600, sendBy: new Date("2026-07-02"), arrivesFrom: new Date("2026-07-03"), arrivesTo: new Date("2026-07-07") }],
          updatedAt: new Date("2026-07-01T11:00:00.000Z"),
          items: [
            {
              id: "order_item_1",
              storeId: "store_1",
              paidCents: 2250,
              productId: "product_1",
              productTitle: "Seller Product",
              productImage: null,
              unitPriceCents: 2500,
              quantity: 1,
              totalCents: 2500,
              sellerFulfillmentStatus: "SHIPPED",
              courier: "DHL",
              trackingNumber: "123 456",
              packingAt: null,
              sentAt: new Date("2026-07-02T09:00:00.000Z"),
              deliveredAt: null,
              product: { id: "product_1", slug: "seller-product", status: "APPROVED" },
              store: { id: "store_1", name: "Seller One", slug: "seller-one" }
            }
          ]
        })
      },
      chat: { findMany: jest.fn().mockResolvedValue([]) },
      review: { findMany: jest.fn().mockResolvedValue([]) },
      store: { findFirst: jest.fn().mockResolvedValue(null) }
    };
    const service = new OrdersService(prisma as never);

    const result = await service.getBuyerOrder("buyer_1", "order_1");

    expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: "order_1",
        buyerId: "buyer_1"
      }
    }));
    expect(result).toMatchObject({
      id: "order_1",
      itemCount: 1,
      refunds: [{ id: "refund_1", storeId: "store_1", amountCents: 500, reason: "A scratch" }],
      // It is on its way already.
      cancellable: [],
      returns: [],
      returnable: [{ storeId: "store_1", items: [{ itemId: "order_item_1", amountsCents: [1750], until: null }], deliveryCents: 600 }],
      shippingAddress: { line1: "123 Market Street" },
      deliveries: [{ storeId: "store_1", priceCents: 600, sendBy: "2026-07-02", arrivesFrom: "2026-07-03", arrivesTo: "2026-07-07" }],
      items: [{ courier: "DHL", sentAt: new Date("2026-07-02T09:00:00.000Z"), trackingPage: expect.stringContaining("tracking-id=123456&") }]
    });
  });

  it("throws when a buyer tries to load an order they do not own", async () => {
    const prisma = {
      order: {
        findFirst: jest.fn().mockResolvedValue(null)
      }
    };
    const service = new OrdersService(prisma as never);

    await expect(service.getBuyerOrder("buyer_1", "other_order")).rejects.toThrow("Order was not found.");
    expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: "other_order",
        buyerId: "buyer_1"
      }
    }));
  });
});

function buildBuyerOrder() {
  return {
    id: "order_1",
    orderNumber: "ORD-TEST",
    status: "PAID",
    subtotalCents: 2500,
    shippingCents: 0,
    taxCents: 0,
    discountCents: 0,
    totalCents: 2500,
    placedAt: new Date("2026-07-01T10:00:00.000Z"),
    createdAt: new Date("2026-07-01T10:00:00.000Z"),
    items: [
      {
        id: "order_item_1",
        productTitle: "Seller Product",
        productImage: null,
        quantity: 1,
        totalCents: 2500,
        store: { id: "store_1", name: "Seller One", slug: "seller-one" }
      }
    ],
    _count: { items: 1 },
    payment: {
      id: "payment_1",
      provider: "stripe",
      status: "PAID",
      amountCents: 2500,
      currency: "USD",
      createdAt: new Date("2026-07-01T10:00:00.000Z")
    }
  };
}
