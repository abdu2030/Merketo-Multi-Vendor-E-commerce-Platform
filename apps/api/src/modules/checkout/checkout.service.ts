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
import { formatMoney } from "../../common/format-money";
import { SecurityLoggerService } from "../../common/logging/security-logger.service";
import { CartCacheService } from "../cart/cart-cache.service";
import { CartOwner, createCartKey, hashCartKey } from "../cart/cart-owner";
import { deliveryTermsSelect, describeDays, quoteEachStall, StallDelivery } from "../delivery/delivery";
import { findCountry } from "../delivery/places";
import { AgreedDiscount, findDiscount, holdUse } from "../discounts/discount";
import { EmailQueueService } from "../jobs/email-queue.service";
import { buyerOf, contactSelect } from "../orders/order-buyer";
import { feeOn, findFees, USUAL_FEE } from "../fees/fee";
import { keepBalance } from "../payouts/balance";
import { PrismaService } from "../prisma/prisma.service";
import { chosenVariantSelect, nameWithOption, priceSelect, withChosenVariant } from "../products/product-options";
import { takeStock } from "../products/product-stock";
import { recordRefusedRefund } from "../refunds/refund-sender.service";
import { ALREADY_REFUNDED, markRefused } from "../refunds/without-order";
import { findPause, pauseSelect } from "../stalls/stall-pause";
import { findTaxRate, workOutTax } from "../tax/tax";
import { AddressFieldsDto } from "../users/dto/address-fields.dto";
import {
  agreeOnDeliveries,
  CHECKOUT_HOLD_MS,
  CheckoutSnapshot,
  paidForEach,
  priceOf,
  promiseFromPayment,
  PurchasedItem,
  readCheckoutSnapshot,
  releaseHeldStock,
  soldForEach,
  VisitorContact
} from "./checkout-purchase";
import { CreateCheckoutSessionDto } from "./dto/create-checkout-session.dto";
import { ExpectedPaymentDto } from "./dto/expected-payment.dto";
import { CreateVisitorCheckoutDto } from "./dto/create-visitor-checkout.dto";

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

  async createCheckoutSession(userId: string, { addressId, discountCode, expected }: CreateCheckoutSessionDto) {
    const stripe = this.requireStripe();
    const address = await this.findCheckoutAddress(userId, addressId);

    // The second kind was opened by a visitor whose cart has since moved to this account.
    await this.closeEarlierCheckouts({ OR: [{ buyerId: userId }, { cart: { userId } }] });

    const cart = await this.findCheckoutCart({ userId });
    const session = await this.openPaymentPage(stripe, cart, {
      discountCode,
      expected,
      address: snapshotAddress(address),
      email: cart?.user?.email,
      metadata: { userId, addressId: address.id }
    });

    return { ...session, addressId: address.id };
  }

  /** For someone without an account. Their cart stands in for them: only its key can see how this ends. */
  async createVisitorCheckoutSession(visitorKey: string | null, dto: CreateVisitorCheckoutDto) {
    const stripe = this.requireStripe();
    const visitorKeyHash = visitorKey && hashCartKey(visitorKey);

    if (visitorKeyHash) {
      await this.closeEarlierCheckouts({ cart: { visitorKeyHash } });
    }

    const cart = visitorKeyHash ? await this.findCheckoutCart({ visitorKeyHash }) : null;
    const { discountCode, email, expected, fullName, ...address } = dto;

    return this.openPaymentPage(stripe, cart, {
      discountCode,
      expected,
      address: snapshotAddress(address),
      contact: { email, fullName },
      email,
      metadata: {}
    });
  }

  private requireStripe() {
    if (!this.stripe) {
      throw new ServiceUnavailableException("Stripe is not configured.");
    }

    return this.stripe;
  }

  /** Takes the cart's items off the shelf and asks Stripe for a page to pay for them on. */
  private async openPaymentPage(
    stripe: Stripe,
    cart: CheckoutCart | null,
    payer: {
      address: ReturnType<typeof snapshotAddress>;
      contact?: VisitorContact;
      discountCode?: string;
      email?: string;
      expected?: ExpectedPaymentDto;
      metadata: Record<string, string>;
    }
  ) {
    if (!cart || cart.items.length === 0) {
      throw new BadRequestException("Add at least one item to the cart before checkout.");
    }

    const country = findCountry(payer.address.country);
    const taxRate = await findTaxRate(this.prisma, country);
    const deliveries = quoteEachStall(cart.items, country);
    const paidDeliveries = deliveries.filter(({ priceCents }) => priceCents > 0);

    if (cart.items.length + paidDeliveries.length + (taxRate ? 1 : 0) > 100) {
      throw new BadRequestException("Stripe Checkout supports up to 100 line items per session.");
    }

    const foreign = cart.items.find(({ product }) => product.currency.toUpperCase() !== "USD");

    if (foreign) {
      throw new ConflictException(`${foreign.product.title} has a price in another currency, so nobody can buy it yet. Take it out of your cart.`);
    }

    const paused = [...new Set(cart.items.flatMap(({ product: { store } }) => (findPause(store) ? store.name : [])))];

    if (paused.length > 0) {
      // The cart may have been read before the stall closed, and the buyer looks at it next.
      await this.forgetCachedCart(cart.userId);
      throw new ConflictException(`${paused.join(" and ")} ${paused.length === 1 ? "is" : "are"} taking a break. Take what comes from there out of your cart to buy the rest.`);
    }

    const invalidItems = cart.items.filter((item) => !isPurchasableCartItem(item));

    if (invalidItems.length > 0) {
      throw new ConflictException("Resolve unavailable or out-of-stock cart items before checkout.");
    }

    const unreachable = deliveries.filter(({ delivers }) => !delivers).map(({ storeName }) => storeName);

    if (unreachable.length > 0) {
      throw new ConflictException(
        `${unreachable.join(" and ")} ${unreachable.length === 1 ? "doesn’t" : "don’t"} deliver to ${country?.name ?? payer.address.country}. Choose another address, or take those things out of your cart.`
      );
    }

    const currency = cart.items[0].product.currency.toLowerCase();
    const codeUser = { userId: cart.userId, email: payer.email };
    const discount = payer.discountCode
      ? (await findDiscount(this.prisma, payer.discountCode, { items: cart.items, deliveries }, codeUser)).agreed
      : undefined;
    const agreedTax = workOutTax(taxRate, { items: cart.items, deliveries, discount });
    // The rate can change later, and a refund needs to know what this tax was for.
    const tax = agreedTax && { ...agreedTax, onDelivery: taxRate?.onDelivery };
    const snapshot = buildCheckoutSnapshot(cart, payer.address, { contact: payer.contact, deliveries, discount, tax });
    const { totalCents: amountCents } = priceOf(snapshot);

    if (amountCents < 1) {
      throw new BadRequestException("Cart total must be greater than zero before checkout.");
    }

    if (payer.expected && !isAsExpected(payer.expected, amountCents, snapshot)) {
      // The buyer looks at the cart next, so it has to show the prices of now.
      await this.forgetCachedCart(cart.userId);
      throw new ConflictException("The total or a delivery date has just changed. Please look at your order again before you pay.");
    }

    const holdExpiresAt = new Date(Date.now() + CHECKOUT_HOLD_MS);
    const checkoutMetadata = { cartId: cart.id, ...payer.metadata };
    // Stripe takes amounts off with a coupon of its own. This one is only for this payment.
    const coupon =
      discount && (await stripe.coupons.create({ amount_off: discount.cents, currency, duration: "once", max_redemptions: 1, name: discount.code }));
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: cart.id,
      customer_email: payer.email,
      line_items: [
        ...cart.items.map((item) => ({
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
        ...paidDeliveries.map(({ priceCents, storeId, storeName }) => ({
          quantity: 1,
          price_data: {
            currency,
            unit_amount: priceCents,
            product_data: { name: `Delivery from ${storeName}`, metadata: { storeId } }
          }
        })),
        ...(tax?.cents
          ? [{ quantity: 1, price_data: { currency, unit_amount: tax.cents, product_data: { name: `Tax, ${tax.basisPoints / 100}%` } } }]
          : [])
      ],
      ...(coupon ? { discounts: [{ coupon: coupon.id }] } : {}),
      success_url: `${this.frontendUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${this.frontendUrl}/checkout?checkout=cancelled`,
      expires_at: Math.floor(holdExpiresAt.getTime() / 1000),
      metadata: checkoutMetadata,
      payment_intent_data: {
        metadata: checkoutMetadata
      }
    });

    try {
      // Stripe takes the discount off itself. Without one, it only adds up our own prices.
      if (coupon && session.amount_total !== amountCents) {
        this.securityLogger.log("PAYMENT_PAGE_AMOUNT_MISMATCH", {
          provider: WEBHOOK_PROVIDER,
          sessionId: session.id,
          expectedAmountCents: amountCents,
          stripeAmountCents: session.amount_total
        }, "error");
        throw new ServiceUnavailableException("We couldn’t open the payment page. Please try again.");
      }

      await this.prisma.$transaction(async (tx) => {
        // If this cart is moving to an account at this very moment, one of the two waits for the other.
        const stillThere = await tx.cart.updateMany({ where: { id: cart.id }, data: { updatedAt: new Date() } });

        if (stillThere.count !== 1) {
          throw new ConflictException("Your cart has changed. Check it, then try again.");
        }

        const soldOut = await takeStock(tx, snapshot.items);

        if (soldOut) {
          throw new ConflictException(`There are not enough of "${nameWithOption(soldOut.title, soldOut.optionLabel)}" left. Update your cart and try again.`);
        }

        if (discount) {
          await holdUse(tx, discount.codeId, codeUser);
        }

        await tx.payment.create({
          data: {
            buyerId: cart.userId,
            cartId: cart.id,
            discountCodeId: discount?.codeId,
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
      await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
      throw error;
    }

    await this.forgetCachedCart(cart.userId);

    return {
      sessionId: session.id,
      url: session.url,
      amountCents,
      currency: currency.toUpperCase()
    };
  }

  /** Tells a buyer who has come back from Stripe how their checkout ended. */
  async getCheckoutStatus(owner: CartOwner, sessionId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: {
        providerRef: sessionId,
        ...("userId" in owner
          ? { buyerId: owner.userId }
          : { buyerId: null, cart: { visitorKeyHash: hashCartKey(owner.visitorKey ?? "") } })
      },
      select: {
        status: true,
        refundReason: true,
        order: { select: { id: true, orderNumber: true, linkKey: true } }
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
      // One that looks like Stripe's most likely is, and then our secret is wrong and no message gets through.
      const level = /^t=\d+,.*\bv1=[0-9a-f]{64}\b/.test(signature) ? "error" : "warn";

      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", { provider: WEBHOOK_PROVIDER, reason: "invalid_signature" }, level);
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
      case "refund.failed":
      case "refund.updated":
        return recordRefusedRefund(this.prisma, event.data.object as Stripe.Refund);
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
      select: { id: true, buyerId: true, cart: { select: { userId: true } }, checkoutSnapshot: true }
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

    await this.forgetCachedCart(cartUserOf(payment));

    return { action: "payment_updated", sessionId, paymentStatus: status };
  }

  /** A buyer has one open payment page at a time, so the same cart can't be held or paid for twice. */
  private async closeEarlierCheckouts(theirs: Prisma.PaymentWhereInput) {
    const earlier = await this.prisma.payment.findMany({
      where: { ...theirs, orderId: null, holdStatus: StockHoldStatus.HELD },
      select: { id: true, providerRef: true, refundReason: true, buyerId: true }
    });

    for (const payment of earlier) {
      if ((await this.settleCheckout(payment)) === "ordered") {
        throw new ConflictException(
          payment.buyerId
            ? "Your earlier payment went through. Check your orders before paying again."
            : "Your earlier payment went through. We’ve sent you an email about that order."
        );
      }
    }
  }

  /** Only accounts' carts are cached. */
  private async forgetCachedCart(userId: string | null | undefined) {
    if (userId) {
      await this.cartCache.invalidate(userId);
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
    const checkout = {
      sessionId: session.id,
      eventId,
      cartId: session.client_reference_id ?? session.metadata?.cartId,
      buyerId: session.metadata?.userId,
      addressId: session.metadata?.addressId
    };

    try {
      const result = await this.prisma.$transaction((tx) => this.createOrder(tx, checkout));

      if (result.action === "refund_owed") {
        return this.sendRefund(session);
      }

      if (result.action !== "order_created") {
        return result;
      }

      const { cartUserId, emailContext, ...response } = result;
      await this.forgetCachedCart(cartUserId);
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
    checkout: { sessionId: string; eventId?: string } & CheckoutMetadata
  ) {
    const { sessionId } = checkout;
    const payment = await tx.payment.findUnique({
      where: { providerRef: sessionId },
      select: {
        id: true,
        orderId: true,
        buyerId: true,
        cartId: true,
        cart: { select: { userId: true } },
        buyer: { select: { fullName: true } },
        amountCents: true,
        currency: true,
        checkoutSnapshot: true,
        holdStatus: true,
        refundReason: true,
        createdAt: true
      }
    });

    if (!payment) {
      return { action: "payment_not_found" as const, sessionId };
    }

    if (payment.orderId) {
      return { action: "order_already_created" as const, orderId: payment.orderId, sessionId };
    }

    const { buyerId } = payment;

    if ((checkout.buyerId ?? null) !== buyerId) {
      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", {
        provider: WEBHOOK_PROVIDER,
        reason: "buyer_mismatch",
        sessionId,
        paymentId: payment.id,
        expectedBuyerId: buyerId,
        metadataBuyerId: checkout.buyerId
      });
      throw new ConflictException("Stripe payment buyer does not match checkout metadata.");
    }

    if (payment.refundReason) {
      return { action: "refund_owed" as const, sessionId };
    }

    // Two messages about one payment can arrive together. Only the one that claims it makes the order.
    // If the cart moved to an account a moment ago, Stripe's next message finds the right cart.
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, cartId: payment.cartId, orderId: null, refundReason: null, holdStatus: payment.holdStatus },
      data: { holdStatus: StockHoldStatus.USED, status: PaymentStatus.PAID, rawEventId: checkout.eventId }
    });

    if (claimed.count !== 1) {
      throw new ConflictException("This payment is already being processed.");
    }

    const purchase =
      readCheckoutSnapshot(payment.checkoutSnapshot) ?? (await this.readPurchaseFromCart(tx, checkout));
    const { deliveries = [], discount, tax } = purchase;
    const { discountCents, shippingCents, subtotalCents, taxCents, totalCents } = priceOf(purchase);
    const paid = paidForEach(purchase);
    const sold = soldForEach(purchase);

    if (payment.amountCents !== totalCents || payment.currency !== purchase.currency) {
      this.securityLogger.log("PAYMENT_VERIFICATION_FAILURE", {
        provider: WEBHOOK_PROVIDER,
        reason: "amount_or_currency_mismatch",
        sessionId,
        paymentId: payment.id,
        expectedAmountCents: payment.amountCents,
        currentSubtotalCents: subtotalCents,
        currentShippingCents: shippingCents,
        currentDiscountCents: discountCents,
        currentTaxCents: taxCents,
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

    const fees = await findFees(tx, items.map(({ productId }) => productId));
    const order = await tx.order.create({
      data: {
        ...(buyerId
          ? { buyerId, contactName: payment.buyer?.fullName }
          : { contactName: purchase.contact?.fullName, contactEmail: purchase.contact?.email, linkKey: createCartKey() }),
        orderNumber: generateOrderNumber(),
        status: OrderStatus.PAID,
        subtotalCents,
        shippingCents,
        discountCents,
        discountCode: discount?.code,
        discountStoreId: discount?.storeId,
        taxCents,
        taxBasisPoints: tax?.basisPoints,
        totalCents,
        shippingAddress: purchase.shippingAddress,
        items: {
          create: items.map((item, index) => ({
            productId: item.productId,
            variantId: item.variantId,
            storeId: item.storeId,
            productTitle: item.title,
            optionLabel: item.optionLabel,
            productImage: item.image,
            unitPriceCents: item.unitPriceCents,
            quantity: item.quantity,
            totalCents: item.unitPriceCents * item.quantity,
            paidCents: paid.items[index],
            soldCents: sold.items[index],
            feeCents: feeOn(sold.items[index], fees.get(item.productId) ?? USUAL_FEE),
            sellerFulfillmentStatus: OrderStatus.PAID
          }))
        },
        deliveries: {
          create: promiseFromPayment(deliveries, payment.createdAt).map((promise, index) => ({ ...promise, paidCents: paid.deliveries[index], earnedCents: sold.deliveries[index] }))
        }
      },
      select: orderEmailSelect
    });

    await tx.payment.update({ where: { id: payment.id }, data: { orderId: order.id } });
    await keepBalance(tx, order.id);
    await removePurchasedFromCart(tx, payment.cartId ?? purchase.cartId, items);

    return {
      action: "order_created" as const,
      cartUserId: cartUserOf(payment),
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
    { addressId, buyerId, cartId }: CheckoutMetadata
  ) {
    if (!cartId || !buyerId || !addressId) {
      throw new BadRequestException("Stripe checkout session is missing order metadata.");
    }

    const [cart, address] = await Promise.all([
      this.findOrderCart(tx, cartId, buyerId),
      this.findOrderAddress(tx, addressId, buyerId)
    ]);

    if (!cart || cart.items.length === 0) {
      throw new CannotFulfilError("The cart was emptied before the payment arrived.");
    }

    if (!address) {
      throw new CannotFulfilError("The delivery address was removed before the payment arrived.");
    }

    return buildCheckoutSnapshot(cart, snapshotAddress(address));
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
        checkoutSnapshot: true,
        buyerId: true,
        cart: { select: { userId: true } },
        buyer: { select: { id: true, email: true, fullName: true } }
      }
    });
    const { buyer } = payment;
    const recipient = buyer ?? readCheckoutSnapshot(payment.checkoutSnapshot)?.contact;

    if (payment.orderId) {
      return { action: "order_already_created" as const, orderId: payment.orderId, sessionId: session.id };
    }

    if (!payment.refundReason || payment.refundRef) {
      return { action: "already_refunded" as const, sessionId: session.id };
    }

    // Says that a try is running. Until it is over, nobody can note that the buyer was paid another way.
    const claimed = await this.prisma.payment.updateMany({
      where: { id: payment.id, status: PaymentStatus.PAID, refundRef: null },
      data: { updatedAt: new Date() }
    });

    if (!claimed.count) {
      return { action: "already_refunded" as const, sessionId: session.id };
    }

    const refundRef = await this.requestRefund(session, payment.id, payment.refundReason);
    const title = "Your payment was refunded";
    const message =
      `We could not complete your order, so we refunded ${formatMoney(payment.amountCents, payment.currency)} ` +
      "to the card or account you paid with. Banks usually take 5 to 10 business days to show it.";
    const firstToFinish = await this.prisma.$transaction(async (tx) => {
      const finished = await tx.payment.updateMany({
        // News about an earlier try doesn't undo this one. But what the bank already said about this one stands,
        // and when Stripe only says that there was a refund, it can be the one that the bank refused.
        where: {
          id: payment.id,
          status: PaymentStatus.PAID,
          OR: [{ refundRef: null }, ...(refundRef === ALREADY_REFUNDED ? [] : [{ refundRef: { not: refundRef } }])]
        },
        data: { status: PaymentStatus.REFUNDED, refundRef, refundedAt: new Date() }
      });

      if (finished.count === 1 && buyer) {
        await tx.notification.create({
          data: { userId: buyer.id, type: NotificationType.ORDER, title, message }
        });
      }

      return finished.count === 1;
    });

    if (firstToFinish) {
      await this.forgetCachedCart(cartUserOf(payment));
    }

    if (firstToFinish && recipient) {
      await this.emailQueue.enqueue(`payment-refunded-${payment.id}`, {
        kind: "notification",
        to: recipient.email,
        recipientName: recipient.fullName,
        forVisitor: !buyer,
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
        // The bank said no at once. Another try would only bring more of these, so a person has to pay the buyer.
        await markRefused(this.prisma, paymentId, refund.id);
        throw new Error(`Stripe reported the refund as ${refund.status}.`);
      }

      return refund.id;
    } catch (error) {
      // Refunded by hand in Stripe, or by an earlier attempt whose answer never reached us.
      if (getStripeErrorCode(error) === "charge_already_refunded") {
        return ALREADY_REFUNDED;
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
        linkKey: context.linkKey ?? undefined,
        orderNumber: context.orderNumber,
        items: context.items,
        itemCount: context.itemCount,
        deliveryCents: context.deliveryCents,
        discount: context.discount,
        taxCents: context.taxCents,
        totalCents: context.totalCents,
        currency: context.currency,
        days: context.days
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
          deliveryCents: seller.deliveryCents,
          discount: seller.discount,
          totalCents: seller.totalCents + seller.deliveryCents - (seller.discount?.cents ?? 0),
          currency: context.currency,
          days: seller.days
        })
      )
    ]);
  }

  private async findCheckoutCart(owner: { userId: string } | { visitorKeyHash: string }) {
    const cart = await this.prisma.cart.findFirst({
      where: {
        ...owner,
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

/** Whose cart a payment is for. A visitor's payment can belong to a cart that has moved to an account since. */
function cartUserOf(payment: { buyerId: string | null; cart: { userId: string | null } | null }) {
  return payment.buyerId ?? payment.cart?.userId;
}

const orderEmailSelect = {
  id: true,
  orderNumber: true,
  shippingCents: true,
  discountCents: true,
  discountCode: true,
  discountStoreId: true,
  taxCents: true,
  totalCents: true,
  deliveries: {
    select: {
      storeId: true,
      priceCents: true,
      sendBy: true,
      arrivesFrom: true,
      arrivesTo: true,
      store: { select: { name: true } }
    }
  },
  linkKey: true,
  ...contactSelect,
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
  userId: true,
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
          ...priceSelect,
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
              openedAt: true,
              ...pauseSelect,
              ...deliveryTermsSelect,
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
  postalCode: true,
  phone: true
} as const;

type CheckoutCart = NonNullable<Awaited<ReturnType<CheckoutService["findCheckoutCart"]>>>;
type CheckoutCartItem = CheckoutCart["items"][number];
/** What we asked Stripe to remember. Checkouts by visitors have only a cart. */
type CheckoutMetadata = { cartId?: string; buyerId?: string; addressId?: string };
/** One from an account also has an id and a label. */
type DeliveryAddress = AddressFieldsDto | Prisma.AddressGetPayload<{ select: typeof addressSnapshotSelect }>;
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
    /** Of the items alone. */
    totalCents: number;
    deliveryCents: number;
    /** Only from the stall's own code. */
    discount?: { cents: number; code: string };
    days: string[];
  }>();
  const discount = order.discountCode ? { cents: order.discountCents, code: order.discountCode } : undefined;

  for (const item of order.items) {
    const store = item.store;
    const existing = sellers.get(store.id);

    if (existing) {
      existing.items.push(describeItem(item));
      existing.itemCount += item.quantity;
      existing.totalCents += item.totalCents;
      continue;
    }

    const delivery = order.deliveries.find(({ storeId }) => storeId === store.id);

    sellers.set(store.id, {
      storeId: store.id,
      storeName: store.name,
      fullName: store.sellerProfile.user.fullName,
      email: store.sellerProfile.user.email,
      items: [describeItem(item)],
      itemCount: item.quantity,
      totalCents: item.totalCents,
      deliveryCents: delivery?.priceCents ?? 0,
      discount: order.discountStoreId === store.id ? discount : undefined,
      days: delivery ? [`Send it by ${describeDays(delivery.sendBy, delivery.sendBy)}.`] : []
    });
  }

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    deliveryCents: order.shippingCents,
    discount,
    taxCents: order.taxCents,
    totalCents: order.totalCents,
    currency,
    days: order.deliveries.map(({ arrivesFrom, arrivesTo, store }) => `${store.name}: arrives ${describeDays(arrivesFrom, arrivesTo)}`),
    items: order.items.map(describeItem),
    itemCount: order.items.reduce((total, item) => total + item.quantity, 0),
    linkKey: order.linkKey,
    buyer: buyerOf(order),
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
    item.product.store.openedAt !== null &&
    item.product.store.sellerProfile.status === SellerStatus.APPROVED
  );
}

/** A page that was open for a while can show an older price or date than the one we are about to agree on. */
function isAsExpected(expected: ExpectedPaymentDto, amountCents: number, { deliveries = [] }: CheckoutSnapshot) {
  const inOrder = (days: string[]) => [...days].sort().join();

  return expected.totalCents === amountCents && inOrder(expected.arrivals) === inOrder(deliveries.map(({ arrivesTo }) => arrivesTo));
}

function buildCheckoutSnapshot(
  cart: CheckoutCart,
  shippingAddress: Prisma.InputJsonObject,
  { contact, deliveries = [], discount, tax }: { contact?: VisitorContact; deliveries?: StallDelivery[]; discount?: AgreedDiscount; tax?: CheckoutSnapshot["tax"] } = {}
): CheckoutSnapshot {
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
    deliveries: agreeOnDeliveries(deliveries),
    shippingAddress,
    ...(contact ? { contact } : {}),
    ...(discount ? { discount } : {}),
    ...(tax ? { tax } : {})
  };
}

/**
 * A price change, an edit or a product being archived must not cancel something already paid for.
 * Only an administrator's decision does: a rejected product, or a store that is no longer approved.
 * A seller who closes the stall for a while still sends what someone was paying for at that moment.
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
  order: { id: string } | null;
}) {
  if (payment.order) {
    return "ordered" as const;
  }

  if (payment.refundReason) {
    return payment.status === PaymentStatus.REFUNDED ? ("refunded" as const) : ("refunding" as const);
  }

  return payment.status === PaymentStatus.EXPIRED || payment.status === PaymentStatus.FAILED
    ? ("not_paid" as const)
    : ("processing" as const);
}

function snapshotAddress(address: DeliveryAddress) {
  return {
    ...("id" in address ? { id: address.id, label: address.label } : {}),
    line1: address.line1,
    line2: address.line2,
    city: address.city,
    state: address.state,
    country: address.country,
    postalCode: address.postalCode,
    phone: address.phone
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

function isUniqueConstraintError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function normalizeUrl(url: string) {
  return url.replace(/\/+$/, "");
}
