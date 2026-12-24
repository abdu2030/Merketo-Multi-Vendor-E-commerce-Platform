import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { OrderStatus, PaymentStatus, Prisma, RefundDecider, ReturnStatus, SellerStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { readCourier } from "../orders/couriers";
import { buyerOf, contactSelect } from "../orders/order-buyer";
import { lockOrder } from "../orders/order-status";
import { PrismaService } from "../prisma/prisma.service";
import { nameWithOption } from "../products/product-options";
import { leftWithStall, refundableSelect } from "../refunds/what-is-left";
import { describeReturn, whyWords } from "./describe-return";
import { AnswerReturnDto, AskForReturnDto, SendBackDto } from "./dto/return.dto";
import { answersFor, isStallsFault, isWaiting, priceReturn, returnableAt, ReturnRecord, returnsSelect, whatIsMissing } from "./what-can-come-back";

/** An order of someone with an account, or of whoever has the link from its emails. */
export type Theirs = { id: string; buyerId: string } | { linkKey: string };

const open = Object.values(ReturnStatus).filter(isWaiting);

const CHANGED = "This order has just changed. Look at it again before you decide.";
const CHANGED_RETURN = "This return has just changed. Look at it again before you decide.";
/** Every one sends the stall an email. */
const MOST_CHANGES_OF_MIND = 5;
const MOST_PHOTOS_OF_AN_ORDER = 40;
const MOST_ENDED = 50;

@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly cloudinary: CloudinaryService,
    private readonly emailQueue: EmailQueueService
  ) {}

  /** Keeps a photo until the buyer asks for the return that it belongs to. */
  async addPhoto(theirs: Theirs, file: string) {
    const orderId = await this.findOrder(theirs);
    const [sent, photos] = await Promise.all([
      this.prisma.orderItem.count({ where: { orderId, sellerFulfillmentStatus: { in: [OrderStatus.SHIPPED, OrderStatus.DELIVERED] } } }),
      this.prisma.orderReturnPhoto.count({ where: { orderId } })
    ]);

    if (!sent || photos >= MOST_PHOTOS_OF_AN_ORDER) {
      throw new ConflictException(sent ? "This order has too many photos already." : "Nothing in this order can be returned.");
    }

    const { publicId, url } = await this.cloudinary.uploadImage(file, `orders/${orderId}/returns`);

    return this.prisma.orderReturnPhoto.create({ data: { orderId, publicId, url }, select: { id: true, url: true } });
  }

  /** A buyer wants to give something back to one stall. The amount is what their page promised them. */
  async ask(theirs: Theirs, { amountCents, items, note, photoIds, reason, storeId }: AskForReturnDto) {
    const orderId = await this.findOrder(theirs);
    const actorUserId = "buyerId" in theirs ? theirs.buyerId : null;
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: orderSelect });
      const offer = order.payment?.status === PaymentStatus.PAID ? returnableAt(order, storeId) : null;
      const price = offer && priceReturn(offer, items, reason);

      if (price?.amountCents !== amountCents) {
        throw new ConflictException(CHANGED);
      }

      if ((await tx.orderReturn.count({ where: { orderId, storeId, status: ReturnStatus.WITHDRAWN } })) >= MOST_CHANGES_OF_MIND) {
        throw new ConflictException("You changed your mind about this order too often to ask again.");
      }

      const { id } = await tx.orderReturn.create({
        data: { orderId, storeId, reason, note, deliveryCents: price.deliveryCents, items: { create: price.items } },
        select: { id: true }
      });
      const attached = await tx.orderReturnPhoto.updateMany({ where: { id: { in: photoIds }, orderId, returnId: null }, data: { returnId: id } });

      if (attached.count !== photoIds.length) {
        throw new BadRequestException("One of the photos is gone. Please add it again.");
      }

      await this.auditLogs.create({
        actorUserId,
        action: "ORDER_RETURN_ASKED",
        entity: "Order",
        entityId: orderId,
        metadata: { orderNumber: order.orderNumber, storeId, returnId: id, reason, amountCents, items: price.items }
      }, tx);

      return { order, one: { id, storeId, reason, note: note ?? null, items: price.items } };
    });

    await this.tellStall("ASKED", saved);
  }

  /** The buyer has sent it. Saying so again corrects the tracking number. */
  async sendBack(theirs: Theirs, returnId: string, dto: SendBackDto) {
    const [courier, trackingNumber] = [readCourier(dto.courier), dto.trackingNumber ?? null];
    const changed = await this.changeTheirs(theirs, returnId, "ORDER_RETURN_SENT", ({ sentAt, status }) =>
      status === ReturnStatus.ACCEPTED || status === ReturnStatus.SENT ? { status: ReturnStatus.SENT, courier, trackingNumber, sentAt: sentAt ?? new Date() } : null
    );

    if (changed.one.status === ReturnStatus.ACCEPTED) {
      await this.tellStall("SENT", changed, [courier, trackingNumber && `tracking number ${trackingNumber}`].filter(Boolean).join(", "));
    }
  }

  /** The buyer keeps it after all. */
  async withdraw(theirs: Theirs, returnId: string) {
    const changed = await this.changeTheirs(theirs, returnId, "ORDER_RETURN_WITHDRAWN", ({ status }) =>
      status === ReturnStatus.ASKED || status === ReturnStatus.ACCEPTED ? { status: ReturnStatus.WITHDRAWN } : null
    );

    await this.tellStall("WITHDRAWN", changed);
  }

  /** Everything that waits for someone, the oldest first, and then the last ones that ended. */
  async listForSeller(userId: string) {
    const storeId = await this.findStore(userId);
    const select = { ...returnsSelect.select, order: { select: { ...refundableSelect, id: true, shippingAddress: true } } } as const;
    const [waiting, ended, last] = await Promise.all([
      this.prisma.orderReturn.findMany({ where: { storeId, status: { in: open } }, orderBy: { createdAt: "asc" }, select }),
      this.prisma.orderReturn.findMany({ where: { storeId, status: { notIn: open } }, orderBy: { updatedAt: "desc" }, take: MOST_ENDED, select }),
      this.prisma.orderReturn.findFirst(lastAddressOf(storeId))
    ]);

    return {
      returns: [...waiting, ...ended].map(({ order, ...one }) => ({
        ...describeReturn(one, order, (order.shippingAddress as { country?: unknown } | null)?.country),
        orderId: order.id,
        answers: answersFor(RefundDecider.SELLER, one)
      })),
      /** Where the seller told the last buyer to send something, so they don't have to type it again. */
      sendBackTo: last?.answer ?? null
    };
  }

  async answerAsSeller(userId: string, returnId: string, dto: AnswerReturnDto) {
    await this.answer(RefundDecider.SELLER, { actorUserId: userId, storeId: await this.findStore(userId) }, returnId, dto);
  }

  /** Lets the buyer send it back, or says why not. Giving the money back is an answer too, and goes through the refunds. */
  async answer(by: "SELLER" | "ADMIN", { actorUserId, storeId }: { actorUserId: string; storeId?: string }, returnId: string, { how, status: seen, text }: AnswerReturnDto) {
    const found = await this.prisma.orderReturn.findFirst({ where: { id: returnId, storeId }, select: { orderId: true } });

    if (!found) {
      throw new NotFoundException("Return was not found.");
    }

    const answer = { answer: text, answeredBy: by, answeredAt: new Date() };
    const changed = await this.change(found.orderId, returnId, actorUserId, `ORDER_RETURN_${how}_BY_${by}`, (one) => {
      if (one.status !== seen || !answersFor(by, one).includes(how)) {
        return null;
      }

      return how === "SEND_BACK"
        ? { ...answer, status: ReturnStatus.ACCEPTED, courier: null, trackingNumber: null, sentAt: null }
        : { ...answer, status: one.status === ReturnStatus.REFUNDED ? ReturnStatus.REFUNDED : ReturnStatus.REFUSED };
    });

    await this.tellBuyer(by, how === "SEND_BACK" ? "ACCEPTED" : "REFUSED", changed, text);
  }

  private async changeTheirs(theirs: Theirs, returnId: string, action: string, decide: Decide) {
    const orderId = await this.findOrder(theirs);

    if (!(await this.prisma.orderReturn.count({ where: { id: returnId, orderId } }))) {
      throw new NotFoundException("Return was not found.");
    }

    return this.change(orderId, returnId, "buyerId" in theirs ? theirs.buyerId : null, action, decide);
  }

  /** Changes a return once nobody else can. The answer has the return as it was. No decision means that it is too late for this one. */
  private change(orderId: string, returnId: string, actorUserId: string | null, action: string, decide: Decide) {
    return this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: orderSelect });
      const one = order.returns.find(({ id }) => id === returnId);
      const data = one && decide(one, order);

      if (!data) {
        throw new ConflictException(CHANGED_RETURN);
      }

      await tx.orderReturn.update({ where: { id: returnId }, data });

      // The first delivery comes back only when the buyer keeps nothing, so another return can't promise it any more.
      if (data.status === ReturnStatus.WITHDRAWN) {
        await tx.orderReturn.updateMany({ where: { orderId, storeId: one.storeId, id: { not: returnId }, status: { in: open } }, data: { deliveryCents: 0 } });
      }

      await this.auditLogs.create({ actorUserId, action, entity: "Order", entityId: orderId, metadata: { orderNumber: order.orderNumber, storeId: one.storeId, returnId, from: one.status } }, tx);

      return { order, one };
    });
  }

  private async tellStall(news: "ASKED" | "SENT" | "WITHDRAWN", { one, order }: { one: Pick<ReturnRecord, "id" | "items" | "note" | "reason" | "storeId">; order: Order }, parcel?: string) {
    const { items, store } = describeThings(order, one);

    // The queue drops a name it has already seen, and a buyer can send something twice when the marketplace says so.
    await this.emailQueue.enqueue(`seller-order-return-${one.id}-${news}-${Date.now()}`, {
      kind: "seller-order-return",
      news,
      to: store.sellerProfile.user.email,
      recipientName: store.sellerProfile.user.fullName,
      orderId: order.id,
      orderNumber: order.orderNumber,
      storeName: store.name,
      items,
      why: whyWords[one.reason],
      note: one.note ?? undefined,
      parcel: parcel || undefined
    });
  }

  private async tellBuyer(by: "SELLER" | "ADMIN", news: "ACCEPTED" | "REFUSED", { one, order }: { one: ReturnRecord; order: Order }, answer: string) {
    const { items, store } = describeThings(order, one);
    const buyer = buyerOf(order);

    await this.emailQueue.enqueue(`order-return-${one.id}-${news}-${Date.now()}`, {
      kind: "order-return",
      by,
      news,
      to: buyer.email,
      recipientName: buyer.fullName,
      orderId: order.id,
      linkKey: order.linkKey ?? undefined,
      orderNumber: order.orderNumber,
      storeName: store.name,
      items,
      answer,
      stallPays: isStallsFault(one.reason),
      amountCents: whatIsMissing(one, leftWithStall(order, one.storeId)).totalCents,
      currency: order.payment?.currency ?? "USD"
    });
  }

  private async findStore(userId: string) {
    const store = await this.prisma.store.findFirst({
      where: { status: SellerStatus.APPROVED, sellerProfile: { userId, status: SellerStatus.APPROVED } },
      select: { id: true }
    });

    if (!store) {
      throw new ForbiddenException("Seller store must be approved before answering returns.");
    }

    return store.id;
  }

  private async findOrder(theirs: Theirs) {
    const found = await this.prisma.order.findFirst({ where: theirs, select: { id: true } });

    if (!found) {
      throw new NotFoundException("Order was not found.");
    }

    return found.id;
  }
}

/** The last time that a stall told a buyer where to send something. */
const lastAddressOf = (storeId: string) =>
  ({
    where: { storeId, answeredBy: RefundDecider.SELLER, answer: { not: null }, status: { in: [ReturnStatus.ACCEPTED, ReturnStatus.SENT, ReturnStatus.REFUNDED] } },
    orderBy: { answeredAt: "desc" },
    select: { answer: true }
  }) as const satisfies Prisma.OrderReturnFindFirstArgs;

function describeThings(order: Order, { items }: Pick<ReturnRecord, "items">) {
  const things = items.map(({ orderItemId, quantity }) => ({ item: order.items.find(({ id }) => id === orderItemId)!, quantity }));

  return { store: things[0].item.store, items: things.map(({ item, quantity }) => `${quantity} × ${nameWithOption(item.productTitle, item.optionLabel)}`) };
}

const orderSelect = {
  ...refundableSelect,
  id: true,
  orderNumber: true,
  linkKey: true,
  ...contactSelect,
  buyer: { select: { id: true, fullName: true, email: true, phone: true } },
  placedAt: true,
  returns: returnsSelect,
  deliveries: { select: { ...refundableSelect.deliveries.select, arrivesTo: true } },
  items: {
    select: {
      ...refundableSelect.items.select,
      quantity: true,
      sentAt: true,
      deliveredAt: true,
      productTitle: true,
      optionLabel: true,
      store: { select: { name: true, sellerProfile: { select: { user: { select: { email: true, fullName: true } } } } } }
    }
  }
} as const satisfies Prisma.OrderSelect;

type Order = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
type Decide = (one: ReturnRecord, order: Order) => Prisma.OrderReturnUpdateInput | null;
