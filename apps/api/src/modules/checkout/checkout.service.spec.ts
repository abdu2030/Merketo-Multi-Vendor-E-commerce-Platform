import { ConfigService } from "@nestjs/config";
import { OrderStatus, PaymentStatus, ProductStatus, SellerStatus, StockHoldStatus } from "@prisma/client";
import { CartCacheService } from "../cart/cart-cache.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { CheckoutService } from "./checkout.service";

describe("CheckoutService webhook order handling", () => {
  function createService(
    prisma: Record<string, unknown>,
    cartCache: Partial<CartCacheService> = {},
    emailQueue: Partial<EmailQueueService> = {}
  ) {
    const config = {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          STRIPE_SECRET_KEY: ["sk", "test", "local"].join("_"),
          STRIPE_WEBHOOK_SECRET: "stripe-webhook-local",
          FRONTEND_URL: "http://localhost:3000"
        };

        return values[key];
      })
    } as unknown as ConfigService;

    return new CheckoutService(
      prisma as never,
      { invalidate: jest.fn(), ...cartCache } as unknown as CartCacheService,
      { enqueue: jest.fn(), ...emailQueue } as unknown as EmailQueueService,
      config
    );
  }

  it("skips processing when the webhook event was already processed", async () => {
    const prisma = {
      webhookEvent: {
        findUnique: jest.fn().mockResolvedValue({ id: "webhook_1", status: "PROCESSED" }),
        update: jest.fn()
      }
    };
    const service = createService(prisma);
    const processStripeWebhookEvent = jest.fn();

    (service as unknown as { constructStripeWebhookEvent: jest.Mock }).constructStripeWebhookEvent = jest.fn().mockReturnValue({
      id: "evt_duplicate",
      type: "checkout.session.completed",
      data: { object: {} }
    });
    (service as unknown as { processStripeWebhookEvent: jest.Mock }).processStripeWebhookEvent = processStripeWebhookEvent;

    const result = await service.handleStripeWebhook("stripe-signature", Buffer.from("{}"));

    expect(result).toEqual({
      received: true,
      duplicate: true,
      eventId: "evt_duplicate",
      eventType: "checkout.session.completed"
    });
    expect(processStripeWebhookEvent).not.toHaveBeenCalled();
    expect(prisma.webhookEvent.update).not.toHaveBeenCalled();
  });

  it("creates an order once from the saved purchase, logs the sale, and takes only bought items out of the cart", async () => {
    const invalidate = jest.fn();
    const enqueue = jest.fn().mockResolvedValue(true);
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValue(buildHeldPayment()),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn()
      },
      cart: { findFirst: jest.fn() },
      category: { findMany: jest.fn().mockResolvedValue([]) },
      feeRate: { findMany: jest.fn().mockResolvedValue([]) },
      product: {
        findMany: jest.fn().mockResolvedValue([buildSoldProduct()]),
        updateMany: jest.fn()
      },
      inventoryLog: {
        create: jest.fn()
      },
      order: {
        // What the stall gets for it is tested with a real database, in tests/checkout-payments.cjs.
        findUniqueOrThrow: jest.fn().mockResolvedValue({ balanceLines: [], items: [] }),
        create: jest.fn().mockResolvedValue({
          id: "order_1",
          orderNumber: "ORD-TEST",
          shippingCents: 0,
          totalCents: 4000,
          deliveries: [],
          buyer: {
            fullName: "Buyer One",
            email: "buyer@example.com"
          },
          items: [{
            id: "order_item_1",
            productTitle: "Test Shoes",
            optionLabel: "Size: 42",
            quantity: 2,
            totalCents: 4000,
            store: {
              id: "store_1",
              name: "Seller Store",
              sellerProfile: {
                user: {
                  fullName: "Seller One",
                  email: "seller@example.com"
                }
              }
            }
          }]
        })
      },
      cartItem: {
        deleteMany: jest.fn(),
        updateMany: jest.fn()
      }
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx))
    };
    const service = createService(prisma, { invalidate }, { enqueue });
    const session = {
      id: "cs_test_1",
      client_reference_id: "cart_1",
      metadata: {
        userId: "buyer_1",
        addressId: "address_1"
      }
    };

    const result = await (service as unknown as {
      createOrderFromPaidCheckoutSession: (checkoutSession: typeof session, eventId: string) => Promise<unknown>;
    }).createOrderFromPaidCheckoutSession(session, "evt_paid_1");

    expect(result).toMatchObject({
      action: "order_created",
      orderId: "order_1",
      itemCount: 1,
      totalCents: 4000,
      sessionId: "cs_test_1"
    });
    // The stock was taken when checkout started, and the live cart is not consulted.
    expect(tx.product.updateMany).not.toHaveBeenCalled();
    expect(tx.cart.findFirst).not.toHaveBeenCalled();
    expect(tx.inventoryLog.create).toHaveBeenCalledWith({
      data: {
        productId: "product_1",
        variantId: null,
        change: -2,
        reason: "ORDER_PAID",
        actorUserId: "buyer_1"
      }
    });
    expect(tx.order.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        buyerId: "buyer_1",
        status: OrderStatus.PAID,
        subtotalCents: 4000,
        totalCents: 4000,
        items: {
          create: [expect.objectContaining({
            productId: "product_1",
            storeId: "store_1",
            quantity: 2,
            totalCents: 4000,
            sellerFulfillmentStatus: OrderStatus.PAID
          })]
        }
      })
    }));
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment_1", cartId: "cart_1", orderId: null, refundReason: null, holdStatus: StockHoldStatus.HELD },
      data: { holdStatus: StockHoldStatus.USED, status: PaymentStatus.PAID, rawEventId: "evt_paid_1" }
    });
    expect(tx.payment.update).toHaveBeenCalledWith({ where: { id: "payment_1" }, data: { orderId: "order_1" } });
    expect(tx.cartItem.deleteMany).toHaveBeenCalledWith({
      where: { cartId: "cart_1", productId: "product_1", variantId: null, quantity: { lte: 2 } }
    });
    expect(tx.cartItem.updateMany).toHaveBeenCalledWith({
      where: { cartId: "cart_1", productId: "product_1", variantId: null, quantity: { gt: 2 } },
      data: { quantity: { decrement: 2 } }
    });
    expect(invalidate).toHaveBeenCalledWith("buyer_1");
    expect(enqueue).toHaveBeenCalledWith(
      "order-confirmation-order_1",
      expect.objectContaining({
        kind: "order-confirmation",
        to: "buyer@example.com",
        orderNumber: "ORD-TEST",
        items: ["2 × Test Shoes (Size: 42)"],
        itemCount: 2,
        totalCents: 4000
      })
    );
    expect(enqueue).toHaveBeenCalledWith(
      "seller-new-order-order_1-store_1",
      expect.objectContaining({
        kind: "seller-new-order",
        to: "seller@example.com",
        storeName: "Seller Store",
        items: ["2 × Test Shoes (Size: 42)"],
        itemCount: 2,
        totalCents: 4000
      })
    );
  });

  it("refunds a paid checkout when its released stock has been sold to someone else", async () => {
    const enqueue = jest.fn();
    const refund = jest.fn().mockResolvedValue({ id: "re_1", status: "succeeded" });
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValue(buildHeldPayment({ holdStatus: StockHoldStatus.RELEASED })),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: "payment_1", checkoutSnapshot: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 })
      },
      product: {
        findMany: jest.fn().mockResolvedValue([buildSoldProduct()]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 })
      },
      inventoryLog: { create: jest.fn() },
      order: { create: jest.fn() },
      cartItem: { deleteMany: jest.fn() },
      notification: { create: jest.fn() }
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
      payment: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: "payment_1",
          orderId: null,
          amountCents: 4000,
          currency: "USD",
          refundReason: "Sold out: Test Shoes",
          refundRef: null,
          buyerId: "buyer_1",
          cart: { userId: "buyer_1" },
          buyer: { id: "buyer_1", email: "buyer@example.com", fullName: "Buyer One" }
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 })
      }
    };
    const service = createService(prisma, {}, { enqueue });
    (service as unknown as { stripe: unknown }).stripe = { refunds: { create: refund } };
    const session = {
      id: "cs_test_1",
      client_reference_id: "cart_1",
      payment_intent: "pi_1",
      metadata: { userId: "buyer_1", addressId: "address_1" }
    };

    await expect((service as unknown as {
      createOrderFromPaidCheckoutSession: (checkoutSession: typeof session, eventId: string) => Promise<unknown>;
    }).createOrderFromPaidCheckoutSession(session, "evt_paid_1")).resolves.toMatchObject({ action: "payment_refunded" });

    expect(tx.order.create).not.toHaveBeenCalled();
    expect(tx.inventoryLog.create).not.toHaveBeenCalled();
    expect(tx.cartItem.deleteMany).not.toHaveBeenCalled();
    expect(refund).toHaveBeenCalledTimes(1);
    expect(refund).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: "pi_1" }));
    expect(enqueue).toHaveBeenCalledWith("payment-refunded-payment_1", expect.objectContaining({ to: "buyer@example.com" }));
  });
});

function buildHeldPayment(overrides: { holdStatus?: StockHoldStatus } = {}) {
  return {
    id: "payment_1",
    orderId: null,
    buyerId: "buyer_1",
    cartId: "cart_1",
    cart: { userId: "buyer_1" },
    amountCents: 4000,
    currency: "USD",
    refundReason: null,
    createdAt: new Date(),
    holdStatus: StockHoldStatus.HELD,
    checkoutSnapshot: {
      cartId: "cart_1",
      currency: "USD",
      items: [{ productId: "product_1", storeId: "store_1", title: "Test Shoes", image: null, unitPriceCents: 2000, quantity: 2 }],
      shippingAddress: { line1: "123 Market Street", city: "Addis Ababa", country: "ET" }
    },
    ...overrides
  };
}

function buildSoldProduct() {
  return {
    id: "product_1",
    status: ProductStatus.APPROVED,
    store: { status: SellerStatus.APPROVED, sellerProfile: { status: SellerStatus.APPROVED } }
  };
}
