import { ConflictException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OrderStatus, PaymentStatus, ProductStatus, SellerStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { CartCacheService } from "../cart/cart-cache.service";
import { CheckoutService } from "../checkout/checkout.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { RefundSender } from "../refunds/refund-sender.service";
import { RefundsService } from "../refunds/refunds.service";

describe("Inventory and concurrency security", () => {
  it("gives the final item to one of two paid checkout sessions and owes the other a refund", async () => {
    let stockQuantity = 1;
    let ordersCreated = 0;
    const prisma = {
      $transaction: jest.fn((callback: (transaction: ReturnType<typeof createCheckoutTx>) => Promise<unknown>) =>
        callback(createCheckoutTx({
          getStock: () => stockQuantity,
          decrementStock: (quantity) => {
            stockQuantity -= quantity;
          },
          onOrderCreated: () => {
            ordersCreated += 1;
          }
        }))
      )
    };
    const service = createCheckoutService(prisma);
    const sendRefund = jest.fn().mockResolvedValue({ action: "payment_refunded" });
    (service as unknown as { sendRefund: jest.Mock }).sendRefund = sendRefund;
    const firstSession = buildPaidSession("cs_final_item_a", "cart_a", "buyer_a");
    const secondSession = buildPaidSession("cs_final_item_b", "cart_b", "buyer_b");

    const first = await (service as unknown as CheckoutInternals).createOrderFromPaidCheckoutSession(firstSession, "evt_a");
    const second = await (service as unknown as CheckoutInternals).createOrderFromPaidCheckoutSession(secondSession, "evt_b");

    expect(first).toMatchObject({ action: "order_created" });
    expect(second).toEqual({ action: "payment_refunded" });
    expect(sendRefund).toHaveBeenCalledTimes(1);
    expect(sendRefund).toHaveBeenCalledWith(secondSession);
    expect(stockQuantity).toBe(0);
    expect(ordersCreated).toBe(1);
    expect(stockQuantity).toBeGreaterThanOrEqual(0);
  });

  it("does not reduce stock for failed payment events", async () => {
    const tx = {
      payment: {
        // The payment is marked as failed, and there is no hold to release.
        updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 })
      },
      product: { updateMany: jest.fn() },
      inventoryLog: { create: jest.fn() }
    };
    const prisma = {
      payment: { findUnique: jest.fn().mockResolvedValue({ id: "payment_1", buyerId: "buyer_1", checkoutSnapshot: null }) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx))
    };
    const service = createCheckoutService(prisma);

    const result = await (service as unknown as {
      updateCheckoutSessionPayment: (session: { id: string }, status: PaymentStatus, eventId: string) => Promise<unknown>;
    }).updateCheckoutSessionPayment({ id: "cs_failed" }, PaymentStatus.FAILED, "evt_failed");

    expect(result).toMatchObject({ action: "payment_updated", paymentStatus: PaymentStatus.FAILED });
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment_1", orderId: null, refundReason: null },
      data: { status: PaymentStatus.FAILED, rawEventId: "evt_failed" }
    });
    expect(tx.product.updateMany).not.toHaveBeenCalled();
    expect(tx.inventoryLog.create).not.toHaveBeenCalled();
  });

  it("does not reduce stock twice for duplicate paid processing jobs", async () => {
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: "payment_1",
          orderId: "order_1",
          buyerId: "buyer_1",
          amountCents: 1000,
          currency: "USD",
          status: PaymentStatus.PAID
        }),
        update: jest.fn()
      },
      order: { findUniqueOrThrow: jest.fn().mockResolvedValue(buildOrderEmailRecord()), create: jest.fn() },
      product: { updateMany: jest.fn() },
      inventoryLog: { create: jest.fn() },
      cartItem: { deleteMany: jest.fn() },
      cart: { update: jest.fn() }
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx))
    };
    const enqueue = jest.fn();
    const service = createCheckoutService(prisma, { enqueue });

    const result = await (service as unknown as CheckoutInternals)
      .createOrderFromPaidCheckoutSession(buildPaidSession("cs_duplicate", "cart_1", "buyer_1"), "evt_duplicate_job");

    expect(result).toMatchObject({ action: "order_already_created", orderId: "order_1" });
    expect(tx.product.updateMany).not.toHaveBeenCalled();
    expect(tx.inventoryLog.create).not.toHaveBeenCalled();
    expect(tx.order.create).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("restores stock only once when the same seller cancellation is retried", async () => {
    let stockQuantity = 0;
    let itemStatus: OrderStatus = OrderStatus.PAID;
    const tx = {
      $queryRaw: jest.fn(),
      orderItem: {
        update: jest.fn(async ({ data }: { data: { sellerFulfillmentStatus: OrderStatus } }) => {
          itemStatus = data.sellerFulfillmentStatus;
        })
      },
      product: {
        updateMany: jest.fn(async ({ data }: { data: { stockQuantity: { increment: number } } }) => {
          stockQuantity += data.stockQuantity.increment;
          return { count: 1 };
        })
      },
      productVariant: { count: jest.fn().mockResolvedValue(0) },
      inventoryLog: { createMany: jest.fn() },
      orderReturn: { findMany: jest.fn().mockResolvedValue([]) },
      refund: { create: jest.fn().mockResolvedValue({ id: "refund_1", amountCents: 1000 }) },
      payment: { update: jest.fn() },
      order: { findUniqueOrThrow: jest.fn().mockResolvedValue({ balanceLines: [], items: [] }), update: jest.fn(), findUnique: jest.fn().mockImplementation(async () => buildRefundableOrder(itemStatus)) }
    };
    const prisma = {
      store: { findFirst: jest.fn().mockResolvedValue({ id: "store_1" }) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx))
    };
    const send = jest.fn();
    const refunds = new RefundsService(
      prisma as never,
      { create: jest.fn() } as unknown as AuditLogsService,
      { enqueue: jest.fn() } as unknown as EmailQueueService,
      { send } as unknown as RefundSender
    );
    const cancel = () =>
      refunds.giveBackAsSeller("seller_user_1", "order_1", { items: [{ itemId: "order_item_1", amountCents: 1000, status: OrderStatus.PAID }], deliveryCents: 0, leftCents: 1000, reason: "Sold out" });

    await cancel();
    await expect(cancel()).rejects.toBeInstanceOf(ConflictException);

    expect(tx.product.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.inventoryLog.createMany).toHaveBeenCalledTimes(1);
    expect(tx.refund.create).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(stockQuantity).toBe(1);
  });
});

type CheckoutInternals = {
  createOrderFromPaidCheckoutSession: (session: ReturnType<typeof buildPaidSession>, eventId: string) => Promise<unknown>;
};

function createCheckoutService(
  prisma: Record<string, unknown>,
  emailQueue: Partial<EmailQueueService> = {}
) {
  return new CheckoutService(
    prisma as never,
    { invalidate: jest.fn() } as unknown as CartCacheService,
    { enqueue: jest.fn(), ...emailQueue } as unknown as EmailQueueService,
    {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          STRIPE_SECRET_KEY: ["sk", "test", "local"].join("_"),
          STRIPE_WEBHOOK_SECRET: "stripe-webhook-local",
          FRONTEND_URL: "http://localhost:3000"
        };

        return values[key];
      })
    } as unknown as ConfigService
  );
}

function createCheckoutTx(state: {
  getStock: () => number;
  decrementStock: (quantity: number) => void;
  onOrderCreated: () => void;
}) {
  return {
    payment: {
      findUnique: jest.fn(({ where }: { where: { providerRef: string } }) => Promise.resolve({
        id: `payment_${where.providerRef}`,
        orderId: null,
        buyerId: where.providerRef.endsWith("a") ? "buyer_a" : "buyer_b",
        amountCents: 1000,
        currency: "USD",
        checkoutSnapshot: null,
        holdStatus: null,
        refundReason: null,
        createdAt: new Date()
      })),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: "payment", checkoutSnapshot: null }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn()
    },
    cart: {
      findFirst: jest.fn(({ where }: { where: { id: string; userId: string } }) => Promise.resolve(buildCheckoutCart(where.id, where.userId))),
      update: jest.fn()
    },
    address: { findFirst: jest.fn().mockResolvedValue({ id: "address_1", label: "Home", line1: "1 Main", line2: null, city: "City", state: null, country: "US", postalCode: "10001" }) },
    category: { findMany: jest.fn().mockResolvedValue([]) },
    feeRate: { findMany: jest.fn().mockResolvedValue([]) },
    product: {
      findMany: jest.fn().mockResolvedValue([{
        id: "product_final_item",
        status: ProductStatus.APPROVED,
        store: { status: SellerStatus.APPROVED, sellerProfile: { status: SellerStatus.APPROVED } }
      }]),
      updateMany: jest.fn(async ({ where, data }: { where: { stockQuantity: { gte: number } }; data: { stockQuantity: { increment: number } } }) => {
        if (state.getStock() >= where.stockQuantity.gte) {
          state.decrementStock(-data.stockQuantity.increment);
          return { count: 1 };
        }

        return { count: 0 };
      })
    },
    productVariant: { count: jest.fn().mockResolvedValue(0) },
    inventoryLog: { create: jest.fn() },
    order: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ balanceLines: [], items: [] }),
      create: jest.fn(async () => {
        state.onOrderCreated();
        return buildOrderEmailRecord();
      })
    },
    cartItem: { deleteMany: jest.fn(), updateMany: jest.fn() }
  };
}

function buildPaidSession(id: string, cartId: string, buyerId: string) {
  return {
    id,
    payment_status: "paid",
    client_reference_id: cartId,
    metadata: { userId: buyerId, addressId: "address_1" }
  };
}

function buildCheckoutCart(cartId: string, buyerId: string) {
  return {
    id: cartId,
    user: { email: `${buyerId}@example.test` },
    items: [
      {
        quantity: 1,
        variant: null,
        product: {
          id: "product_final_item",
          title: "Final Item",
          priceCents: 1000,
          sales: [],
          currency: "USD",
          stockQuantity: 1,
          optionNames: [],
          status: ProductStatus.APPROVED,
          category: { isActive: true },
          store: {
            id: "store_1",
            name: "Seller Store",
            status: SellerStatus.APPROVED,
            sellerProfile: { status: SellerStatus.APPROVED }
          },
          images: []
        }
      }
    ]
  };
}

function buildOrderEmailRecord() {
  return {
    id: "order_1",
    orderNumber: "ORD-STOCK",
    shippingCents: 0,
    totalCents: 1000,
    deliveries: [],
    buyer: { fullName: "Buyer One", email: "buyer@example.com" },
    items: [
      {
        id: "order_item_1",
        quantity: 1,
        totalCents: 1000,
        store: {
          id: "store_1",
          name: "Seller Store",
          sellerProfile: { user: { fullName: "Seller One", email: "seller@example.com" } }
        }
      }
    ]
  };
}

function buildRefundableOrder(sellerFulfillmentStatus: OrderStatus) {
  const isRefunded = sellerFulfillmentStatus === OrderStatus.CANCELLED;

  return {
    id: "order_1",
    orderNumber: "ORD-STOCK",
    linkKey: null,
    contactName: null,
    contactEmail: null,
    buyer: { id: "buyer_1", fullName: "Buyer One", email: "buyer@example.com", phone: null },
    payment: { status: PaymentStatus.PAID, amountCents: 1000, currency: "USD" },
    deliveries: [],
    refunds: isRefunded ? [{ storeId: "store_1", amountCents: 1000, lines: [{ orderItemId: "order_item_1", amountCents: 1000 }] }] : [],
    items: [{
      id: "order_item_1",
      storeId: "store_1",
      productId: "product_1",
      variantId: null,
      quantity: 1,
      totalCents: 1000,
      paidCents: 1000,
      productTitle: "Seller Product",
      optionLabel: null,
      sellerFulfillmentStatus,
      store: { name: "Seller Store", sellerProfile: { user: { email: "seller@example.com", fullName: "Seller One" } } }
    }]
  };
}
