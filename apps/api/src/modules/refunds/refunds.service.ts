import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { OrderStatus, PaymentStatus, Prisma, RefundDecider, RefundStatus, SellerStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { buyerOf, contactSelect } from "../orders/order-buyer";
import { closedStatus, isClosed, lockOrder, statusOfOrder } from "../orders/order-status";
import { hasLeftStall } from "../orders/parcel-steps";
import { keepBalance } from "../payouts/balance";
import { PrismaService } from "../prisma/prisma.service";
import { nameWithOption } from "../products/product-options";
import { returnStock } from "../products/product-stock";
import { checkEnded, EndedReturn, endReturns } from "../returns/end-returns";
import { isDue, RefundSender } from "./refund-sender.service";
import { cancellableAt, keepsFailing, leftWithStall, refundableSelect } from "./what-is-left";

/** One stall's part of an order, and who decides about it. A buyer without an account has no id. */
type Decision = { orderId: string; storeId: string; actorUserId: string | null };
type Choice = { items: { itemId: string; amountCents: number }[]; deliveryCents: number };
/** With what their page showed, because all of it can change while they write a reason. */
type ChosenByStaff = { items: (Choice["items"][number] & { status: OrderStatus })[]; deliveryCents: number; leftCents: number; reason: string; endsReturn?: EndedReturn };

const CHANGED = "This order has just changed. Look at it again before you decide.";

@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly emailQueue: EmailQueueService,
    private readonly sender: RefundSender
  ) {}

  /** A buyer cancels what a stall hasn't sent yet. The amount is what their page promised them. */
  async cancel(theirs: { id: string; buyerId: string } | { linkKey: string }, { amountCents, storeId }: { amountCents: number; storeId: string }) {
    const found = await this.prisma.order.findFirst({ where: theirs, select: { id: true } });

    if (!found) {
      throw new NotFoundException("Order was not found.");
    }

    await this.decide(RefundDecider.BUYER, { orderId: found.id, storeId, actorUserId: "buyerId" in theirs ? theirs.buyerId : null }, null, (order) => {
      const choice = cancellableAt(order, storeId);

      if (!choice && order.items.some((item) => item.storeId === storeId && hasLeftStall(item.sellerFulfillmentStatus))) {
        throw new ConflictException("It’s too late to cancel this, because the stall has already sent it.");
      }

      if (choice?.amountCents !== amountCents) {
        throw new ConflictException(CHANGED);
      }

      return choice;
    });
  }

  async giveBackAsSeller(userId: string, orderId: string, choice: ChosenByStaff) {
    const store = await this.prisma.store.findFirst({
      where: { status: SellerStatus.APPROVED, sellerProfile: { userId, status: SellerStatus.APPROVED } },
      select: { id: true }
    });

    if (!store) {
      throw new ForbiddenException("Seller store must be approved before giving money back.");
    }

    await this.giveBack("SELLER", { orderId, storeId: store.id, actorUserId: userId }, choice);
  }

  /** A seller or an administrator gives back all or part of what the buyer paid one stall. */
  async giveBack(by: "SELLER" | "ADMIN", decision: Decision, { endsReturn, leftCents, reason, ...choice }: ChosenByStaff) {
    await this.decide(by, { ...decision, endsReturn }, reason, (order) => {
      const left = leftWithStall(order, decision.storeId);

      const hasMoved = choice.items.some(({ itemId, status }) => left.items.some((item) => item.id === itemId && item.status !== status));

      // Someone who presses twice, or decides together with someone else, must not give the same money back twice.
      if (left.leftCents !== leftCents || hasMoved) {
        throw new ConflictException(CHANGED);
      }

      return choice;
    });
  }

  /** The money didn't get through. An administrator tries again, or paid the buyer in some other way. */
  async settle(orderId: string, refundId: string, adminUserId: string, how: "AGAIN" | "ANOTHER_WAY") {
    await this.prisma.$transaction(async (tx) => {
      const settled = await tx.refund.updateMany({
        where: {
          id: refundId,
          orderId,
          // We keep trying the ones that Stripe says no to, so those only need settling when the buyer has the money. Never during a try.
          OR: [{ status: RefundStatus.FAILED }, ...(how === "ANOTHER_WAY" ? [{ ...keepsFailing, ...isDue() }] : [])]
        },
        data: how === "AGAIN" ? { status: RefundStatus.OWED, attemptedAt: null } : { status: RefundStatus.SENT, providerRef: null, sentAt: new Date() }
      });

      if (!settled.count) {
        const isBeingSent = await tx.refund.count({ where: { id: refundId, orderId, status: RefundStatus.OWED } });

        throw new ConflictException(isBeingSent ? "We’re still trying to send it. Wait 5 minutes, then look again." : CHANGED);
      }

      await this.auditLogs.create({ actorUserId: adminUserId, action: "ORDER_REFUND_SETTLED", entity: "Order", entityId: orderId, metadata: { refundId, how } }, tx);
    });

    if (how === "AGAIN") {
      await this.sender.send(refundId);
    }
  }

  private async decide(by: RefundDecider, { actorUserId, endsReturn, orderId, storeId }: Decision & { endsReturn?: EndedReturn }, reason: string | null, choose: (order: Order) => Choice) {
    const { cancelled, order, refund } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUnique({ where: { id: orderId }, select: orderSelect });
      const theirs = order?.items.filter((item) => item.storeId === storeId) ?? [];

      if (!order || !theirs.length) {
        throw new NotFoundException("Order was not found.");
      }

      const { payment } = order;

      if (!payment || (payment.status !== PaymentStatus.PAID && payment.status !== PaymentStatus.REFUNDED)) {
        throw new ConflictException("Nobody has paid for this order, so there is nothing to give back.");
      }

      const { deliveryCents, items } = choose(order);
      const amountCents = this.check(order, storeId, { deliveryCents, items });
      const finished = this.findFinished(order, storeId, items);

      if (!amountCents && !finished.length) {
        throw new BadRequestException("Choose what to give back.");
      }

      const paymentLeftCents = payment.amountCents - order.refunds.reduce((total, one) => total + one.amountCents, 0) - amountCents;

      if (paymentLeftCents < 0) {
        throw new ConflictException("That is more than the buyer paid for this order.");
      }

      const after = order.items.map((item) => (finished.includes(item) ? { ...item, sellerFulfillmentStatus: closedStatus(item.sellerFulfillmentStatus) } : item));
      const sendsNothing = after.every((item) => item.storeId !== storeId || item.sellerFulfillmentStatus === OrderStatus.CANCELLED);

      if (sendsNothing && leftWithStall(order, storeId).deliveryLeftCents > deliveryCents) {
        throw new BadRequestException("Nothing of this order will be sent now, so give the delivery money back too.");
      }

      if (endsReturn) {
        await checkEnded(tx, { by, ended: endsReturn, left: leftWithStall(order, storeId), orderId, storeId });
      }

      const cancelled = await this.close(tx, finished, actorUserId);
      const lines = [...items.map(({ amountCents, itemId }) => ({ orderItemId: itemId, amountCents })), { orderItemId: null, amountCents: deliveryCents }];
      const refund = amountCents
        ? await tx.refund.create({
            data: { orderId, storeId, returnId: endsReturn?.returnId, decidedBy: by, actorUserId, reason, amountCents, lines: { create: lines.filter((line) => line.amountCents > 0) } },
            select: { id: true, amountCents: true }
          })
        : null;

      const left = { before: leftWithStall(order, storeId), after: leftWithStall({ ...order, refunds: [...order.refunds, { storeId, amountCents, lines }] }, storeId) };

      await keepBalance(tx, orderId);
      await endReturns(tx, { actorUserId, by, ended: endsReturn, left, orderId, refundId: refund?.id ?? null, storeId });
      await tx.order.update({ where: { id: orderId }, data: { status: statusOfOrder(after.map(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus)) } });

      if (!paymentLeftCents) {
        await tx.payment.update({ where: { orderId }, data: { status: PaymentStatus.REFUNDED } });
      }

      await this.auditLogs.create({
        actorUserId,
        action: `ORDER_REFUND_BY_${by}`,
        entity: "Order",
        entityId: orderId,
        metadata: { orderNumber: order.orderNumber, storeId, refundId: refund?.id ?? null, amountCents, reason, items, deliveryCents, closedItemIds: finished.map(({ id }) => id), ...(endsReturn && { endsReturn }) }
      }, tx);

      return { cancelled, order, refund };
    });

    // First, because the seller must not send it any more, and Stripe can take a while.
    await this.tellEveryone(by, order, storeId, { cancelled, reason, refund });

    if (refund) {
      await this.sender.send(refund.id);
    }
  }

  /** The total, if every part of it is really there to give back. */
  private check(order: Order, storeId: string, { deliveryCents, items }: Choice) {
    const left = leftWithStall(order, storeId);

    if (new Set(items.map(({ itemId }) => itemId)).size !== items.length) {
      throw new BadRequestException("Choose each thing once.");
    }

    for (const { amountCents, itemId } of items) {
      const item = left.items.find(({ id }) => id === itemId);

      if (!item) {
        throw new NotFoundException("Order item was not found.");
      }

      if (amountCents > item.leftCents) {
        throw new ConflictException("That is more than the buyer paid for it.");
      }

      // Only something that is still at the stall can be cancelled without any money.
      if (!amountCents && (item.leftCents || hasLeftStall(item.status) || isClosed(item.status))) {
        throw new BadRequestException("Enter how much to give back.");
      }
    }

    if (deliveryCents > left.deliveryLeftCents) {
      throw new ConflictException("That is more than the buyer paid for delivery.");
    }

    return items.reduce((total, { amountCents }) => total + amountCents, deliveryCents);
  }

  /** The things that the buyer no longer pays anything for. */
  private findFinished(order: Order, storeId: string, items: Choice["items"]) {
    const left = leftWithStall(order, storeId).items;

    return order.items.filter(({ id, sellerFulfillmentStatus }) => {
      const chosen = items.find(({ itemId }) => itemId === id);

      return chosen && !isClosed(sellerFulfillmentStatus) && left.find((item) => item.id === id)?.leftCents === chosen.amountCents;
    });
  }

  /** Puts what was never sent back on sale. What was sent is still with the buyer, or comes back with a return. */
  private async close(tx: Prisma.TransactionClient, items: Order["items"], actorUserId: string | null) {
    for (const { id, sellerFulfillmentStatus } of items) {
      await tx.orderItem.update({ where: { id }, data: { sellerFulfillmentStatus: closedStatus(sellerFulfillmentStatus) } });
    }

    const cancelled = items.filter(({ sellerFulfillmentStatus }) => closedStatus(sellerFulfillmentStatus) === OrderStatus.CANCELLED);

    await returnStock(tx, cancelled);
    await tx.inventoryLog.createMany({
      data: cancelled.map(({ productId, quantity, variantId }) => ({ productId, variantId, change: quantity, reason: "ORDER_ITEM_CANCELLED", actorUserId }))
    });

    return cancelled;
  }

  private async tellEveryone(by: RefundDecider, order: Order, storeId: string, { cancelled, reason, refund }: { cancelled: Order["items"]; reason: string | null; refund: { id: string; amountCents: number } | null }) {
    const { store } = order.items.find((item) => item.storeId === storeId)!;
    const buyer = buyerOf(order);
    const about = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      storeName: store.name,
      by,
      items: cancelled.map(({ optionLabel, productTitle, quantity }) => `${quantity} × ${nameWithOption(productTitle, optionLabel)}`),
      amountCents: refund?.amountCents ?? 0,
      currency: order.payment!.currency,
      reason: reason ?? undefined
    };
    // Something that cost nothing can be cancelled without a refund, but only once.
    const key = refund?.id ?? cancelled[0].id;

    await this.emailQueue.enqueue(`order-refund-${key}`, { kind: "order-refund", to: buyer.email, recipientName: buyer.fullName, linkKey: order.linkKey ?? undefined, ...about });

    if (by !== RefundDecider.SELLER) {
      const { email, fullName } = store.sellerProfile.user;

      await this.emailQueue.enqueue(`seller-order-refund-${key}`, { kind: "seller-order-refund", to: email, recipientName: fullName, ...about });
    }
  }
}

const orderSelect = {
  ...refundableSelect,
  id: true,
  orderNumber: true,
  linkKey: true,
  ...contactSelect,
  buyer: { select: { id: true, fullName: true, email: true, phone: true } },
  items: {
    select: {
      ...refundableSelect.items.select,
      productId: true,
      variantId: true,
      quantity: true,
      productTitle: true,
      optionLabel: true,
      store: { select: { name: true, sellerProfile: { select: { user: { select: { email: true, fullName: true } } } } } }
    }
  }
} as const;

type Order = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
