import { OrderStatus, SellerStatus } from "@prisma/client";
import { EmailQueueService } from "../jobs/email-queue.service";
import { SellerOrdersService } from "./seller-orders.service";

describe("SellerOrdersService", () => {
  it("queries only order items for the authenticated seller store", async () => {
    const prisma = {
      sellerProfile: {
        findUnique: jest.fn().mockResolvedValue({
          status: SellerStatus.APPROVED,
          store: {
            id: "store_seller_1",
            name: "Seller One",
            slug: "seller-one",
            status: SellerStatus.APPROVED
          }
        })
      },
      orderItem: {
        findMany: jest.fn().mockResolvedValue([
          buildSellerOrderItem({ id: "order_item_1", storeId: "store_seller_1" })
        ])
      }
    };
    const service = new SellerOrdersService(
      prisma as never,
      { enqueue: jest.fn() } as unknown as EmailQueueService
    );

    const result = await service.getAll("seller_user_1", {});

    expect(prisma.sellerProfile.findUnique).toHaveBeenCalledWith({
      where: { userId: "seller_user_1" },
      include: { store: true }
    });
    expect(prisma.orderItem.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: "store_seller_1" }
    }));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: "order_item_1",
      productTitle: "Seller Product",
      buyer: {
        id: "buyer_1",
        email: "buyer@example.com"
      },
      // Not what the other stall in the same order charges.
      delivery: { priceCents: 600, sendBy: "2026-07-02" },
      left: { totalCents: 2540, deliveryCents: 540, items: [{ itemId: "order_item_1", amountCents: 2000 }] },
      refunds: [{ id: "refund_1", amountCents: 250, reason: "A scratch" }],
      shippingAddress: { line1: "123 Market Street", city: "Addis Ababa", country: "Ethiopia", phone: "+1 555 0100" }
    });
    expect(JSON.stringify(result)).not.toContain("9900");
    // What the buyer calls the address is theirs.
    expect(JSON.stringify(result)).not.toContain("Mum’s house");
  });

  it.each([
    [OrderStatus.PROCESSING, true],
    [OrderStatus.SHIPPED, true],
    [OrderStatus.DELIVERED, false],
    [OrderStatus.CANCELLED, false],
    [OrderStatus.REFUNDED, false]
  ])("shows where a buyer lives only until the parcel has arrived: %s", async (sellerFulfillmentStatus, isShown) => {
    const prisma = {
      sellerProfile: { findUnique: jest.fn().mockResolvedValue({ status: SellerStatus.APPROVED, store: { id: "store_seller_1", name: "Seller One", slug: "seller-one", status: SellerStatus.APPROVED } }) },
      orderItem: { findMany: jest.fn().mockResolvedValue([{ ...buildSellerOrderItem({ id: "order_item_1", storeId: "store_seller_1" }), sellerFulfillmentStatus }]) }
    };
    const answer = JSON.stringify(await new SellerOrdersService(prisma as never, { enqueue: jest.fn() } as unknown as EmailQueueService).getAll("seller_user_1", {}));

    expect([answer.includes("123 Market Street"), answer.includes("+1 555 0100")]).toEqual([isShown, isShown]);
  });

  it("keeps seller fulfillment updates scoped to the seller store", async () => {
    const enqueue = jest.fn().mockResolvedValue(true);
    const tx = {
      $queryRaw: jest.fn(),
      orderItem: {
        update: jest.fn(),
        findMany: jest.fn().mockResolvedValue([{ sellerFulfillmentStatus: OrderStatus.SHIPPED }]),
        // Read again once nobody else can change it, and then once more for the answer.
        findUniqueOrThrow: jest.fn()
          .mockResolvedValueOnce({ id: "order_item_1", orderId: "order_1", sellerFulfillmentStatus: OrderStatus.PAID, courier: null, trackingNumber: null, packingAt: null, sentAt: null, deliveredAt: null })
          .mockResolvedValue(buildSellerOrderItem({ id: "order_item_1", storeId: "store_seller_1", trackingNumber: "TRACK123" }))
      },
      order: {
        update: jest.fn()
      },
      auditLog: {
        create: jest.fn()
      }
    };
    const prisma = {
      sellerProfile: {
        findUnique: jest.fn().mockResolvedValue({
          status: SellerStatus.APPROVED,
          store: {
            id: "store_seller_1",
            name: "Seller One",
            slug: "seller-one",
            status: SellerStatus.APPROVED
          }
        })
      },
      orderItem: {
        findFirst: jest.fn().mockResolvedValue({
          id: "order_item_1",
          orderId: "order_1",
          sellerFulfillmentStatus: OrderStatus.PAID,
          courier: null,
          trackingNumber: null,
          packingAt: null,
          sentAt: null,
          deliveredAt: null
        })
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx))
    };
    const service = new SellerOrdersService(
      prisma as never,
      { enqueue } as unknown as EmailQueueService
    );

    await service.updateFulfillment("seller_user_1", "order_item_1", {
      status: OrderStatus.SHIPPED,
      courier: " dhl ",
      trackingNumber: "TRACK123"
    });

    expect(prisma.orderItem.findFirst).toHaveBeenCalledWith({
      where: {
        id: "order_item_1",
        storeId: "store_seller_1"
      },
      select: {
        id: true,
        orderId: true,
        productId: true,
        variantId: true,
        quantity: true,
        sellerFulfillmentStatus: true,
        courier: true,
        trackingNumber: true,
        packingAt: true,
        sentAt: true,
        deliveredAt: true
      }
    });
    expect(tx.orderItem.update).toHaveBeenCalledWith({
      where: { id: "order_item_1" },
      data: {
        sellerFulfillmentStatus: OrderStatus.SHIPPED,
        courier: "DHL",
        trackingNumber: "TRACK123",
        packingAt: undefined,
        sentAt: expect.any(Date),
        deliveredAt: null
      }
    });
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order_1" },
      data: { status: OrderStatus.SHIPPED }
    });
    expect(enqueue).toHaveBeenCalledWith(
      expect.stringMatching(/^shipping-update-order_item_1-/),
      expect.objectContaining({
        kind: "shipping-update",
        to: "buyer@example.com",
        orderNumber: "ORD-TEST",
        productTitle: "Seller Product (Size: 42)",
        status: OrderStatus.SHIPPED,
        courier: "DHL",
        trackingNumber: "TRACK123",
        trackingPage: expect.stringContaining("tracking-id=TRACK123&")
      })
    );
  });
});

function buildSellerOrderItem({
  id,
  storeId,
  trackingNumber = null
}: {
  id: string;
  storeId: string;
  trackingNumber?: string | null;
}) {
  return {
    id,
    storeId,
    productId: "product_1",
    productTitle: "Seller Product",
    optionLabel: "Size: 42",
    productImage: "https://example.com/product.jpg",
    unitPriceCents: 2500,
    quantity: 1,
    totalCents: 2500,
    sellerFulfillmentStatus: trackingNumber ? OrderStatus.SHIPPED : OrderStatus.PAID,
    trackingNumber,
    createdAt: new Date("2026-07-01T10:00:00.000Z"),
    updatedAt: new Date("2026-07-01T10:00:00.000Z"),
    product: {
      id: "product_1",
      slug: "seller-product",
      status: "APPROVED"
    },
    store: {
      id: storeId,
      name: "Seller One",
      slug: "seller-one"
    },
    order: {
      id: "order_1",
      orderNumber: "ORD-TEST",
      status: OrderStatus.PAID,
      placedAt: new Date("2026-07-01T10:00:00.000Z"),
      chats: [],
      deliveries: [
        { storeId: "store_other", priceCents: 9900, paidCents: 9900, sendBy: new Date("2026-07-09") },
        { storeId, priceCents: 600, paidCents: 540, sendBy: new Date("2026-07-02") }
      ],
      items: [
        { id: "item_other", storeId: "store_other", totalCents: 9900, paidCents: 9900, sellerFulfillmentStatus: OrderStatus.PAID },
        { id, storeId, totalCents: 2500, paidCents: 2250, sellerFulfillmentStatus: OrderStatus.PAID }
      ],
      refunds: [
        { id: "refund_other", storeId: "store_other", amountCents: 9900, reason: "Theirs", lines: [{ orderItemId: "item_other", amountCents: 9900 }] },
        { id: "refund_1", storeId, amountCents: 250, reason: "A scratch", lines: [{ orderItemId: id, amountCents: 250 }] }
      ],
      shippingAddress: { id: "address_1", label: "Mum’s house", line1: "123 Market Street", city: "Addis Ababa", country: "Ethiopia", phone: "+1 555 0100" },
      buyer: {
        id: "buyer_1",
        fullName: "Buyer One",
        email: "buyer@example.com",
        phone: null
      },
      payment: {
        id: "payment_1",
        status: "PAID",
        amountCents: 2500,
        currency: "USD",
        provider: "stripe",
        providerRef: "cs_test_1",
        createdAt: new Date("2026-07-01T10:00:00.000Z")
      }
    }
  };
}
