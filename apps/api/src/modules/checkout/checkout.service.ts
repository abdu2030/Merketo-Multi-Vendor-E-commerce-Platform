import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  CartStatus,
  NotificationType,
  OrderStatus,
  PaymentStatus,
  Prisma,
  ProductStatus,
  SellerStatus,
  StockHoldStatus
} from "@prisma/client";
import Stripe from "stripe";
import { SecurityLoggerService } from "../../common/logging/security-logger.service";
import { CartCacheService } from "../cart/cart-cache.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { PrismaService } from "../prisma/prisma.service";
import { chosenVariantSelect, nameWithOption, withChosenVariant } from "../products/product-options";
import { takeStock } from "../products/product-stock";
import {
  CHECKOUT_HOLD_MS,
  CheckoutSnapshot,
  PurchasedItem,
  readCheckoutSnapshot,
  releaseHeldStock,
  totalCentsOf
} from "./checkout-purchase";

const WEBHOOK_PROVIDER = "stripe";
const WEBHOOK_STATUS_FAILED = "FAILED";
const WEBHOOK_STATUS_PROCESSED = "PROCESSED";
const WEBHOOK_STATUS_PROCESSING = "PROCESSING";
// An event still marked as processing after this long was cut off, for example by a restart.
const WEBHOOK_ABANDONED_AFTER_MS = 2 * 60_000;
const SETTLE_BATCH_SIZE = 50;

/** The buyer has paid, but these items can no longer be sold to them. The answer is always a refund. */
class CannotFulfilError extends Error {}

@Injectable()
export class CheckoutService {
  private readonly stripe: Stripe | null;
  private readonly frontendUrl: string;
  private readonly webhookSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cartCache: CartCacheService,
    private readonly emailQueue: EmailQueueService,
    config: ConfigService,
    private readonly securityLogger: SecurityLoggerService = new SecurityLoggerService()
  ) {
    const secretKey = config.get<string>("STRIPE_SECRET_KEY")?.trim();

    this.stripe = secretKey ? new Stripe(secretKey) : null;
    this.frontendUrl = normalizeUrl(config.get<string>("FRONTEND_URL") ?? "http://localhost:3000");
    this.webhookSecret = config.get<string>("STRIPE_WEBHOOK_SECRET")?.trim() ?? "";
  }

  async createCheckoutSession(userId: string, addressId: string) {
    if (!this.stripe) {
      throw new ServiceUnavailableException("Stripe is not configured.");
    }

    const address = await this.findCheckoutAddress(userId, addressId);
    await this.closeEarlierCheckouts(userId);
    const cart = await this.findCheckoutCart(userId);

    if (!cart || cart.items.length === 0) {
      throw new BadRequestException("Add at least one item to the cart before checkout.");
    }

    if (cart.items.length > 100) {
      throw new BadRequestException("Stripe Checkout supports up to 100 line items per session.");
    }

    const currencies = new Set(cart.items.map((item) => item.product.currency.toLowerCase()));

    if (currencies.size !== 1) {
      throw new ConflictException("Checkout cannot contain multiple currencies.");
    }

    const invalidItems = cart.items.filter((item) => !isPurchasableCartItem(item));

    if (invalidItems.length > 0) {
      throw new ConflictException("Resolve unavailable or out-of-stock cart items before checkout.");
    }

    const currency = cart.items[0].product.currency.toLowerCase();
    const snapshot = buildCheckoutSnapshot(cart, address);
    const amountCents = totalCentsOf(snapshot.items);

    if (amountCents < 1) {
      throw new BadRequestException("Cart total must be greater than zero before checkout.");
    }

    const holdExpiresAt = new Date(Date.now() + CHECKOUT_HOLD_MS);
    const checkoutMetadata = {
      cartId: cart.id,
      userId,
      addressId: address.id
    };
    const session = await this.stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: cart.id,
      customer_email: cart.user?.email,
      line_items: cart.items.map((item) => ({
        quantity: item.quantity,
        price_data: {
          currency,
          unit_amount: item.product.priceCents,
          product_data: {
            name: item.product.title,
            description: [item.optionLabel, item.product.store.name].filter(Boolean).join(" · "),
            images: getStripeImages(item.product.images),
            metadata: {
              productId: item.product.id,
              storeId: item.product.store.id
            }
          }
        }
      })),
      success_url: `${this.frontendUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${this.frontendUrl}/checkout?checkout=cancelled`,
      expires_at: Math.floor(holdExpiresAt.getTime() / 1000),
      metadata: checkoutMetadata,
      payment_intent_data: {
        metadata: checkoutMetadata
      }
    });

    try {
      await this.prisma.$transaction(async (tx) => {
        const soldOut = await takeStock(tx, snapshot.items);

        if (soldOut) {
          throw new ConflictException(`There are not enough of "${nameWithOption(soldOut.title, soldOut.optionLabel)}" left. Update your cart and try again.`);
        }

        await tx.payment.create({
          data: {
            buyerId: userId,
            provider: "stripe",
            providerRef: session.id,
            amountCents,
            currency: snapshot.currency,
            status: PaymentStatus.PENDING,
            checkoutSnapshot: snapshot,
            holdStatus: StockHoldStatus.HELD,
            holdExpiresAt
          }
        });
      });
    } catch (error) {
      // The buyer has not been given this payment page yet. Close it so that it can never be paid.
      await this.stripe.checkout.sessions.expire(session.id).catch(() => undefined);
      throw error;
    }

    await this.cartCache.invalidate(userId);

    return {
      sessionId: session.id,
      url: session.url,
      amountCents,
      currency: currency.toUpperCase(),
      addressId: address.id
    };
  }

  /** Tells a buyer who has come back from Stripe how their checkout ended. */
  async getCheckoutStatus(userId: string, sessionId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { providerRef: sessionId, buyerId: userId },
      select: {
        status: true,
        refundReason: true,
        refundRef: true,
        order: { select: { id: true, orderNumber: true } }
      }
    });

    if (!payment) {
      throw new NotFoundException("Checkout was not found.");
    }

    return { status: describeCheckout(payment), order: payment.order };
  }

  /**
   * Finishes checkouts that Stripe has not told us about, and refunds that have not gone through yet.
   * Every step claims its payment row first, so running this alongside webhooks or another copy is safe.
   */
  async settleOverdueCheckouts() {
    if (!this.stripe) {
      return;
    }

    const overdue = await this.prisma.payment.findMany({
      where: {
        orderId: null,
        OR: [
          { holdStatus: StockHoldStatus.HELD, holdExpiresAt: { lt: new Date() } },
          { refundReason: { not: null }, refundRef: null }
        ]
      },
      orderBy: { updatedAt: "asc" },
      take: SETTLE_BATCH_SIZE,
      select: { id: true, providerRef: true, refundReason: true }
    });

    for (const payment of overdue) {
      let outcome: CheckoutOutcome | "failed" = "failed";

      try {
        outcome = await this.settleCheckout(payment);
      } catch (error) {
        this.securityLogger.log("CHECKOUT_SETTLEMENT_FAILED", {
          paymentId: payment.id,
          refundOwed: Boolean(payment.refundReason),
          reason: error instanceof Error ? error.message : "unknown"
        }, "error");
      }

      if (outcome === "failed" || outcome === "waiting") {
        // Move it to the back of the queue so that it can't keep others from being settled.
        await this.prisma.payment.update({ where: { id: payment.id }, data: { updatedAt: new Date() } });
      }
    }
  }

  async handleStripeWebhook(signature: string | undefined, rawBody: Buffer | undefined) {
    if (!this.stripe) {
      throw new ServiceUnavailableException("Stripe is not configured.");
    }

    if (!this.webhookSecret) {
      throw new ServiceUnavailableException("Stripe webhook secret is not configured.");
    }

    if (!signature) {
      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", {
        provider: WEBHOOK_PROVIDER,
        reason: "missing_signature"
      });
      throw new BadRequestException("Missing Stripe signature header.");
    }

    if (!rawBody) {
      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", {
        provider: WEBHOOK_PROVIDER,
        reason: "missing_raw_body"
      });
      throw new BadRequestException("Missing raw Stripe webhook body.");
    }

    const event = this.constructStripeWebhookEvent(rawBody, signature);
    const gate = await this.beginWebhookEvent(event);

    if (gate.duplicate) {
      return {
        received: true,
        duplicate: true,
        eventId: event.id,
        eventType: event.type
      };
    }

    try {
      const result = await this.processStripeWebhookEvent(event);
      await this.prisma.webhookEvent.update({
        where: { id: gate.id },
        data: {
          status: WEBHOOK_STATUS_PROCESSED,
          processedAt: new Date(),
          failureReason: null
        }
      });

      return {
        received: true,
        duplicate: false,
        eventId: event.id,
        eventType: event.type,
        result
      };
    } catch (error) {
      await this.prisma.webhookEvent.update({
        where: { id: gate.id },
        data: {
          status: WEBHOOK_STATUS_FAILED,
          failureReason: getErrorMessage(error)
        }
      });

      throw error;
    }
  }

  private constructStripeWebhookEvent(rawBody: Buffer, signature: string) {
    try {
      return this.stripe!.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    } catch {
      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", {
        provider: WEBHOOK_PROVIDER,
        reason: "invalid_signature"
      });
      throw new BadRequestException("Invalid Stripe webhook signature.");
    }
  }

  private async beginWebhookEvent(event: Stripe.Event) {
    const existing = await this.prisma.webhookEvent.findUnique({
      where: {
        provider_eventId: {
          provider: WEBHOOK_PROVIDER,
          eventId: event.id
        }
      }
    });

    if (existing?.status === WEBHOOK_STATUS_PROCESSED) {
      return { duplicate: true, id: existing.id };
    }

    if (existing) {
      const claimed = await this.prisma.webhookEvent.updateMany({
        where: {
          id: existing.id,
          OR: [
            { status: WEBHOOK_STATUS_FAILED },
            {
              status: WEBHOOK_STATUS_PROCESSING,
              updatedAt: { lt: new Date(Date.now() - WEBHOOK_ABANDONED_AFTER_MS) }
            }
          ]
        },
        data: {
          eventType: event.type,
          status: WEBHOOK_STATUS_PROCESSING,
          attemptCount: { increment: 1 },
          failureReason: null
        }
      });

      if (claimed.count !== 1) {
        throw eventInProgress();
      }

      return { duplicate: false, id: existing.id };
    }

    try {
      const created = await this.prisma.webhookEvent.create({
        data: {
          provider: WEBHOOK_PROVIDER,
          eventId: event.id,
          eventType: event.type,
          status: WEBHOOK_STATUS_PROCESSING
        }
      });

      return { duplicate: false, id: created.id };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw eventInProgress();
      }

      throw error;
    }
  }

  private async processStripeWebhookEvent(event: Stripe.Event) {
    switch (event.type) {
      case "checkout.session.async_payment_failed":
        return this.updateCheckoutSessionPayment(
          event.data.object as Stripe.Checkout.Session,
          PaymentStatus.FAILED,
          event.id
        );
      case "checkout.session.async_payment_succeeded":
      case "checkout.session.completed":
        return this.createOrderFromVerifiedPaidCheckoutSession(event.data.object as Stripe.Checkout.Session, event.id);
      case "checkout.session.expired":
        return this.updateCheckoutSessionPayment(
          event.data.object as Stripe.Checkout.Session,
          PaymentStatus.EXPIRED,
          event.id
        );
      default:
        return { action: "ignored" };
    }
  }

  private async updateCheckoutSessionPayment(
    session: Stripe.Checkout.Session,
    status: PaymentStatus,
    eventId: string
  ) {
    return this.closeUnpaidCheckout(session.id, status, eventId);
  }

  private async closeUnpaidCheckout(sessionId: string, status: PaymentStatus, eventId?: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { providerRef: sessionId },
      select: { id: true, buyerId: true, checkoutSnapshot: true }
    });

    if (!payment) {
      return { action: "payment_not_found", sessionId };
    }

    const closed = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.payment.updateMany({
        where: { id: payment.id, orderId: null, refundReason: null },
        data: { status, rawEventId: eventId }
      });

      if (updated.count === 1) {
        await releaseHeldStock(tx, payment);
      }

      return updated.count === 1;
    });

    if (!closed) {
      return { action: "payment_already_settled", sessionId };
    }

    await this.cartCache.invalidate(payment.buyerId);

    return { action: "payment_updated", sessionId, paymentStatus: status };
  }

  /** A buyer has one open payment page at a time, so the same cart can't be held or paid for twice. */
  private async closeEarlierCheckouts(userId: string) {
    const earlier = await this.prisma.payment.findMany({
      where: { buyerId: userId, orderId: null, holdStatus: StockHoldStatus.HELD },
      select: { id: true, providerRef: true, refundReason: true }
    });

    for (const payment of earlier) {
      if ((await this.settleCheckout(payment)) === "ordered") {
        throw new ConflictException("Your earlier payment went through. Check your orders before paying again.");
      }
    }
  }

  /** Asks Stripe what happened to a checkout and brings our records in line with the answer. */
  private async settleCheckout(payment: {
    providerRef: string;
    refundReason: string | null;
  }): Promise<CheckoutOutcome> {
    const session = await this.findStripeSession(payment.providerRef);

    if (session?.payment_status === "paid") {
      const result = await this.createOrderFromPaidCheckoutSession(session);

      return "orderId" in result ? "ordered" : "refunded";
    }

    if (payment.refundReason) {
      throw new Error("A refund is owed, but Stripe has no paid checkout for it.");
    }

    // The buyer chose a slower method, such as a bank transfer, and the money can still arrive.
    if (session?.status === "complete" && !hasPaymentFailed(session)) {
      return "waiting";
    }

    if (session?.status === "open") {
      await this.stripe!.checkout.sessions.expire(session.id);
    }

    await this.closeUnpaidCheckout(
      payment.providerRef,
      session?.status === "complete" ? PaymentStatus.FAILED : PaymentStatus.EXPIRED
    );

    return "released";
  }

  private async findStripeSession(sessionId: string) {
    try {
      return await this.stripe!.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent"] });
    } catch (error) {
      if (getStripeErrorCode(error) === "resource_missing") {
        return null;
      }

      throw error;
    }
  }

  private async createOrderFromVerifiedPaidCheckoutSession(session: Stripe.Checkout.Session, eventId: string) {
    const verifiedSession = await this.retrievePaidCheckoutSession(session.id);

    return this.createOrderFromPaidCheckoutSession(verifiedSession, eventId);
  }

  private async retrievePaidCheckoutSession(sessionId: string) {
    const verifiedSession = await this.stripe!.checkout.sessions.retrieve(sessionId);

    if (verifiedSession.payment_status !== "paid") {
      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", {
        provider: WEBHOOK_PROVIDER,
        reason: "session_not_paid",
        sessionId,
        paymentStatus: verifiedSession.payment_status
      });
      throw new ConflictException("Stripe checkout session is not paid.");
    }

    return verifiedSession;
  }

  private async createOrderFromPaidCheckoutSession(session: Stripe.Checkout.Session, eventId?: string) {
    const cartId = session.client_reference_id ?? session.metadata?.cartId;
    const buyerId = session.metadata?.userId;
    const addressId = session.metadata?.addressId;

    if (!cartId || !buyerId || !addressId) {
      throw new BadRequestException("Stripe checkout session is missing order metadata.");
    }

    try {
      const result = await this.prisma.$transaction((tx) =>
        this.createOrder(tx, { sessionId: session.id, eventId, cartId, buyerId, addressId })
      );

      if (result.action === "refund_owed") {
        return this.sendRefund(session);
      }

      if (result.action !== "order_created") {
        return result;
      }

      const { emailContext, ...response } = result;
      await this.cartCache.invalidate(buyerId);
      await this.enqueueOrderEmails(emailContext);
      return response;
    } catch (error) {
      if (!(error instanceof CannotFulfilError)) {
        throw error;
      }

      await this.recordRefundOwed(session.id, error.message, eventId);
      return this.sendRefund(session);
    }
  }

  private async createOrder(
    tx: Prisma.TransactionClient,
    checkout: { sessionId: string; eventId?: string; cartId: string; buyerId: string; addressId: string }
  ) {
    const { sessionId, buyerId } = checkout;
    const payment = await tx.payment.findUnique({
      where: { providerRef: sessionId },
      select: {
        id: true,
        orderId: true,
        buyerId: true,
        amountCents: true,
        currency: true,
        checkoutSnapshot: true,
        holdStatus: true,
        refundReason: true
      }
    });

    if (!payment) {
      return { action: "payment_not_found" as const, sessionId };
    }

    if (payment.orderId) {
      return { action: "order_already_created" as const, orderId: payment.orderId, sessionId };
    }

    if (payment.buyerId !== buyerId) {
      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", {
        provider: WEBHOOK_PROVIDER,
        reason: "buyer_mismatch",
        sessionId,
        paymentId: payment.id,
        expectedBuyerId: payment.buyerId,
        metadataBuyerId: buyerId
      });
      throw new ConflictException("Stripe payment buyer does not match checkout metadata.");
    }

    if (payment.refundReason) {
      return { action: "refund_owed" as const, sessionId };
    }

    // Two messages about one payment can arrive together. Only the one that claims it makes the order.
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, orderId: null, refundReason: null, holdStatus: payment.holdStatus },
      data: { holdStatus: StockHoldStatus.USED, status: PaymentStatus.PAID, rawEventId: checkout.eventId }
    });

    if (claimed.count !== 1) {
      throw new ConflictException("This payment is already being processed.");
    }

    const purchase =
      readCheckoutSnapshot(payment.checkoutSnapshot) ?? (await this.readPurchaseFromCart(tx, checkout));
    const totalCents = totalCentsOf(purchase.items);

    if (payment.amountCents !== totalCents || payment.currency !== purchase.currency) {
      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", {
        provider: WEBHOOK_PROVIDER,
        reason: "amount_or_currency_mismatch",
        sessionId,
        paymentId: payment.id,
        expectedAmountCents: payment.amountCents,
        currentSubtotalCents: totalCents,
        expectedCurrency: payment.currency,
        currentCurrency: purchase.currency
      });
      throw new CannotFulfilError("The amount paid does not match the items.");
    }

    await assertStillSold(tx, purchase.items);

    if (payment.holdStatus !== StockHoldStatus.HELD) {
      const soldOut = await takeStock(tx, purchase.items);

      if (soldOut) {
        throw new CannotFulfilError(`Sold out: ${nameWithOption(soldOut.title, soldOut.optionLabel)}`);
      }
    }

    const items = await forgetRemovedVariants(tx, purchase.items);

    for (const item of items) {
      await tx.inventoryLog.create({
        data: {
          productId: item.productId,
          variantId: item.variantId,
          change: -item.quantity,
          reason: "ORDER_PAID",
          actorUserId: buyerId
        }
      });
    }

    const order = await tx.order.create({
      data: {
        buyerId,
        orderNumber: generateOrderNumber(),
        status: OrderStatus.PAID,
        subtotalCents: totalCents,
        totalCents,
        shippingAddress: purchase.shippingAddress,
        items: {
          create: items.map((item) => ({
            productId: item.productId,
            variantId: item.variantId,
            storeId: item.storeId,
            productTitle: item.title,
            optionLabel: item.optionLabel,
            productImage: item.image,
            unitPriceCents: item.unitPriceCents,
            quantity: item.quantity,
            totalCents: item.unitPriceCents * item.quantity,
            sellerFulfillmentStatus: OrderStatus.PAID
          }))
        }
      },
      select: orderEmailSelect
    });

    await tx.payment.update({ where: { id: payment.id }, data: { orderId: order.id } });
    await removePurchasedFromCart(tx, purchase.cartId, items);

    return {
      action: "order_created" as const,
      orderId: order.id,
      orderNumber: order.orderNumber,
      itemCount: order.items.length,
      totalCents: order.totalCents,
      sessionId,
      emailContext: buildOrderEmailContext(order, purchase.currency)
    };
  }

  /** For payment pages opened before we saved snapshots: the cart is the only record of what was bought. */
  private async readPurchaseFromCart(
    tx: Prisma.TransactionClient,
    checkout: { cartId: string; buyerId: string; addressId: string }
  ) {
    const [cart, address] = await Promise.all([
      this.findOrderCart(tx, checkout.cartId, checkout.buyerId),
      this.findOrderAddress(tx, checkout.addressId, checkout.buyerId)
    ]);

    if (!cart || cart.items.length === 0) {
      throw new CannotFulfilError("The cart was emptied before the payment arrived.");
    }

    if (!address) {
      throw new CannotFulfilError("The delivery address was removed before the payment arrived.");
    }

    return buildCheckoutSnapshot(cart, address);
  }

  // Saved before Stripe is asked, so a crash or an outage delays the refund but can't lose it.
  private async recordRefundOwed(sessionId: string, reason: string, eventId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUniqueOrThrow({
        where: { providerRef: sessionId },
        select: { id: true, checkoutSnapshot: true }
      });
      const recorded = await tx.payment.updateMany({
        where: { id: payment.id, orderId: null, refundReason: null },
        data: { status: PaymentStatus.PAID, refundReason: reason, rawEventId: eventId }
      });

      if (recorded.count === 1) {
        await releaseHeldStock(tx, payment);
      }
    });
  }

  private async sendRefund(session: Stripe.Checkout.Session) {
    const payment = await this.prisma.payment.findUniqueOrThrow({
      where: { providerRef: session.id },
      select: {
        id: true,
        orderId: true,
        amountCents: true,
        currency: true,
        refundReason: true,
        refundRef: true,
        buyer: { select: { id: true, email: true, fullName: true } }
      }
    });

    if (payment.orderId) {
      return { action: "order_already_created" as const, orderId: payment.orderId, sessionId: session.id };
    }

    if (!payment.refundReason || payment.refundRef) {
      return { action: "already_refunded" as const, sessionId: session.id };
    }

    const refundRef = await this.requestRefund(session, payment.id, payment.refundReason);
    const title = "Your payment was refunded";
    const message =
      `We could not complete your order, so we refunded ${formatMoney(payment.amountCents, payment.currency)} ` +
      "to the card or account you paid with. Banks usually take 5 to 10 business days to show it.";
    const firstToFinish = await this.prisma.$transaction(async (tx) => {
      const finished = await tx.payment.updateMany({
        where: { id: payment.id, refundRef: null },
        data: { status: PaymentStatus.REFUNDED, refundRef, refundedAt: new Date() }
      });

      if (finished.count === 1) {
        await tx.notification.create({
          data: { userId: payment.buyer.id, type: NotificationType.ORDER, title, message }
        });
      }

      return finished.count === 1;
    });

    if (firstToFinish) {
      await this.cartCache.invalidate(payment.buyer.id);
      await this.emailQueue.enqueue(`payment-refunded-${payment.id}`, {
        kind: "notification",
        to: payment.buyer.email,
        recipientName: payment.buyer.fullName,
        title,
        message
      });
    }

    return { action: "payment_refunded" as const, sessionId: session.id };
  }

  private async requestRefund(session: Stripe.Checkout.Session, paymentId: string, reason: string) {
    const intent = session.payment_intent;
    const paymentIntentId = typeof intent === "string" ? intent : intent?.id;

    try {
      if (!paymentIntentId) {
        throw new Error("Stripe has no payment to refund for this checkout.");
      }

      const refund = await this.stripe!.refunds.create({
        payment_intent: paymentIntentId,
        metadata: { paymentId, reason: reason.slice(0, 500) }
      });

      if (refund.status === "failed" || refund.status === "canceled") {
        throw new Error(`Stripe reported the refund as ${refund.status}.`);
      }

      return refund.id;
    } catch (error) {
      // Refunded by hand in Stripe, or by an earlier attempt whose answer never reached us.
      if (getStripeErrorCode(error) === "charge_already_refunded") {
        return "already-refunded";
      }

      this.securityLogger.log("PAYMENT_REFUND_FAILED", {
        provider: WEBHOOK_PROVIDER,
        paymentId,
        sessionId: session.id,
        reason: error instanceof Error ? error.message : "unknown"
      }, "error");
      throw error;
    }
  }

  private async enqueueOrderEmails(context: OrderEmailContext) {
    await Promise.all([
      this.emailQueue.enqueue(`order-confirmation-${context.orderId}`, {
        kind: "order-confirmation",
        to: context.buyer.email,
        recipientName: context.buyer.fullName,
        orderId: context.orderId,
        orderNumber: context.orderNumber,
        items: context.items,
        itemCount: context.itemCount,
        totalCents: context.totalCents,
        currency: context.currency
      }),
      ...context.sellers.map((seller) =>
        this.emailQueue.enqueue(`seller-new-order-${context.orderId}-${seller.storeId}`, {
          kind: "seller-new-order",
          to: seller.email,
          recipientName: seller.fullName,
          orderId: context.orderId,
          orderNumber: context.orderNumber,
          storeName: seller.storeName,
          items: seller.items,
          itemCount: seller.itemCount,
          totalCents: seller.totalCents,
          currency: context.currency
        })
      )
    ]);
  }

  private async findCheckoutCart(userId: string) {
    const cart = await this.prisma.cart.findFirst({
      where: {
        userId,
        status: CartStatus.ACTIVE
      },
      select: checkoutCartSelect
    });

    return cart && { ...cart, items: cart.items.map(withChosenVariant) };
  }

  private async findCheckoutAddress(userId: string, addressId: string) {
    const address = await this.prisma.address.findFirst({
      where: { id: addressId, userId },
      select: addressSnapshotSelect
    });

    if (!address) {
      throw new BadRequestException("Select a valid shipping address before checkout.");
    }

    return address;
  }

  private async findOrderCart(tx: Prisma.TransactionClient, cartId: string, userId: string) {
    const cart = await tx.cart.findFirst({
      where: {
        id: cartId,
        userId
      },
      select: checkoutCartSelect
    });

    return cart && { ...cart, items: cart.items.map(withChosenVariant) };
  }

  private findOrderAddress(tx: Prisma.TransactionClient, addressId: string, userId: string) {
    return tx.address.findFirst({
      where: { id: addressId, userId },
      select: addressSnapshotSelect
    });
  }
}

const orderEmailSelect = {
  id: true,
  orderNumber: true,
  totalCents: true,
  buyer: {
    select: {
      fullName: true,
      email: true
    }
  },
  items: {
    select: {
      id: true,
      productTitle: true,
      optionLabel: true,
      quantity: true,
      totalCents: true,
      store: {
        select: {
          id: true,
          name: true,
          sellerProfile: {
            select: {
              user: {
                select: {
                  fullName: true,
                  email: true
                }
              }
            }
          }
        }
      }
    }
  }
} as const;

const checkoutCartSelect = {
  id: true,
  user: {
    select: {
      email: true
    }
  },
  items: {
    orderBy: { createdAt: "asc" },
    select: {
      quantity: true,
      variant: { select: chosenVariantSelect },
      product: {
        select: {
          id: true,
          title: true,
          priceCents: true,
          currency: true,
          stockQuantity: true,
          optionNames: true,
          status: true,
          category: {
            select: { isActive: true }
          },
          store: {
            select: {
              id: true,
              name: true,
              status: true,
              sellerProfile: {
                select: { status: true }
              }
            }
          },
          images: {
            orderBy: { sortOrder: "asc" },
            take: 1,
            select: { url: true }
          }
        }
      }
    }
  }
} as const;

const addressSnapshotSelect = {
  id: true,
  label: true,
  line1: true,
  line2: true,
  city: true,
  state: true,
  country: true,
  postalCode: true
} as const;

type CheckoutCart = NonNullable<Awaited<ReturnType<CheckoutService["findCheckoutCart"]>>>;
type CheckoutCartItem = CheckoutCart["items"][number];
type AddressSnapshot = Prisma.AddressGetPayload<{ select: typeof addressSnapshotSelect }>;
type CheckoutOutcome = "ordered" | "refunded" | "released" | "waiting";
type OrderEmailRecord = Prisma.OrderGetPayload<{ select: typeof orderEmailSelect }>;
type OrderEmailContext = ReturnType<typeof buildOrderEmailContext>;

function buildOrderEmailContext(order: OrderEmailRecord, currency: string) {
  const sellers = new Map<string, {
    storeId: string;
    storeName: string;
    fullName: string;
    email: string;
    items: string[];
    itemCount: number;
    totalCents: number;
  }>();

  for (const item of order.items) {
    const store = item.store;
    const existing = sellers.get(store.id);

    if (existing) {
      existing.items.push(describeItem(item));
      existing.itemCount += item.quantity;
      existing.totalCents += item.totalCents;
      continue;
    }

    sellers.set(store.id, {
      storeId: store.id,
      storeName: store.name,
      fullName: store.sellerProfile.user.fullName,
      email: store.sellerProfile.user.email,
      items: [describeItem(item)],
      itemCount: item.quantity,
      totalCents: item.totalCents
    });
  }

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    totalCents: order.totalCents,
    currency,
    items: order.items.map(describeItem),
    itemCount: order.items.reduce((total, item) => total + item.quantity, 0),
    buyer: order.buyer,
    sellers: [...sellers.values()]
  };
}

function describeItem({ optionLabel, productTitle, quantity }: OrderEmailRecord["items"][number]) {
  return `${quantity} × ${nameWithOption(productTitle, optionLabel)}`;
}

function isPurchasableCartItem(item: CheckoutCartItem) {
  return (
    !item.needsChoice &&
    item.quantity > 0 &&
    item.quantity <= item.product.stockQuantity &&
    item.product.status === ProductStatus.APPROVED &&
    item.product.category.isActive &&
    item.product.store.status === SellerStatus.APPROVED &&
    item.product.store.sellerProfile.status === SellerStatus.APPROVED
  );
}

function buildCheckoutSnapshot(cart: CheckoutCart, address: AddressSnapshot): CheckoutSnapshot {
  return {
    cartId: cart.id,
    currency: cart.items[0].product.currency.toUpperCase(),
    items: cart.items.map((item) => ({
      productId: item.product.id,
      variantId: item.variantId,
      storeId: item.product.store.id,
      title: item.product.title,
      optionLabel: item.optionLabel,
      image: item.product.images[0]?.url ?? null,
      unitPriceCents: item.product.priceCents,
      quantity: item.quantity
    })),
    shippingAddress: snapshotAddress(address)
  };
}

/**
 * A price change, an edit or a product being archived must not cancel something already paid for.
 * Only an administrator's decision does: a rejected product, or a store that is no longer approved.
 */
async function assertStillSold(tx: Prisma.TransactionClient, items: PurchasedItem[]) {
  const products = await tx.product.findMany({
    where: { id: { in: items.map((item) => item.productId) } },
    select: {
      id: true,
      status: true,
      store: { select: { status: true, sellerProfile: { select: { status: true } } } }
    }
  });
  const sold = new Set(
    products
      .filter(
        (product) =>
          product.status !== ProductStatus.REJECTED &&
          product.store.status === SellerStatus.APPROVED &&
          product.store.sellerProfile.status === SellerStatus.APPROVED
      )
      .map((product) => product.id)
  );
  const withdrawn = items.find((item) => !sold.has(item.productId));

  if (withdrawn) {
    throw new CannotFulfilError(`No longer sold: ${withdrawn.title}`);
  }
}

/** A seller can remove an option while someone pays for it. The order keeps its name, but can't point at it. */
async function forgetRemovedVariants(tx: Prisma.TransactionClient, items: PurchasedItem[]) {
  const ids = items.flatMap(({ variantId }) => variantId ?? []);
  const existing = ids.length ? await tx.productVariant.findMany({ where: { id: { in: ids } }, select: { id: true } }) : [];

  return items.map((item) => ({ ...item, variantId: existing.find(({ id }) => id === item.variantId)?.id ?? null }));
}

/** Takes out only what was bought, so anything added while paying stays in the cart. */
async function removePurchasedFromCart(tx: Prisma.TransactionClient, cartId: string, items: PurchasedItem[]) {
  for (const { productId, variantId, quantity } of items) {
    await tx.cartItem.deleteMany({ where: { cartId, productId, variantId, quantity: { lte: quantity } } });
    await tx.cartItem.updateMany({
      where: { cartId, productId, variantId, quantity: { gt: quantity } },
      data: { quantity: { decrement: quantity } }
    });
  }
}

function describeCheckout(payment: {
  status: PaymentStatus;
  refundReason: string | null;
  refundRef: string | null;
  order: { id: string } | null;
}) {
  if (payment.order) {
    return "ordered" as const;
  }

  if (payment.refundReason) {
    return payment.refundRef ? ("refunded" as const) : ("refunding" as const);
  }

  return payment.status === PaymentStatus.EXPIRED || payment.status === PaymentStatus.FAILED
    ? ("not_paid" as const)
    : ("processing" as const);
}

function snapshotAddress(address: AddressSnapshot) {
  return {
    id: address.id,
    label: address.label,
    line1: address.line1,
    line2: address.line2,
    city: address.city,
    state: address.state,
    country: address.country,
    postalCode: address.postalCode
  };
}

function getStripeImages(images: Array<{ url: string }>) {
  const imageUrl = images[0]?.url;

  return imageUrl && /^https?:\/\//i.test(imageUrl) ? [imageUrl] : undefined;
}

function generateOrderNumber() {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();

  return `ORD-${timestamp}-${random}`;
}

function getErrorMessage(_error: unknown) {
  return "Webhook processing failed.";
}

// Any answer other than success makes Stripe send the event again later, which is what we want here.
function eventInProgress() {
  return new ConflictException("This Stripe event is still being processed.");
}

// Stripe returns a payment to "requires_payment_method" when a delayed payment, such as a bank debit, fails.
function hasPaymentFailed(session: Stripe.Checkout.Session) {
  const intent = session.payment_intent;

  return (
    typeof intent === "object" &&
    (intent?.status === "requires_payment_method" || intent?.status === "canceled")
  );
}

function getStripeErrorCode(error: unknown) {
  return typeof error === "object" && error && "code" in error ? error.code : undefined;
}

function formatMoney(amountCents: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amountCents / 100);
}

function isUniqueConstraintError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function normalizeUrl(url: string) {
  return url.replace(/\/+$/, "");
}
