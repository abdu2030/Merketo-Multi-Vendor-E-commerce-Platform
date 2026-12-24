import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { OrderStatus, PaymentStatus, Prisma, ReturnStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { lockOrder } from "../orders/order-status";
import { PrismaService } from "../prisma/prisma.service";
import { nameWithOption } from "../products/product-options";
import { refundableSelect } from "../refunds/what-is-left";
import { whyWords } from "./describe-return";
import { AskForReturnDto } from "./dto/return.dto";
import { priceReturn, returnableAt, returnsSelect } from "./what-can-come-back";

/** An order of someone with an account, or of whoever has the link from its emails. */
export type Theirs = { id: string; buyerId: string } | { linkKey: string };

const CHANGED = "This order has just changed. Look at it again before you decide.";
/** Every one sends the stall an email. */
const MOST_CHANGES_OF_MIND = 5;
const MOST_PHOTOS_OF_AN_ORDER = 40;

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
    const { id, order } = await this.prisma.$transaction(async (tx) => {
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

      return { id, order };
    });
    const bought = items.map(({ itemId, quantity }) => ({ item: order.items.find((item) => item.id === itemId)!, quantity }));
    const { name, sellerProfile } = bought[0].item.store;

    await this.emailQueue.enqueue(`seller-order-return-${id}-asked`, {
      kind: "seller-order-return",
      news: "ASKED",
      to: sellerProfile.user.email,
      recipientName: sellerProfile.user.fullName,
      orderId,
      orderNumber: order.orderNumber,
      storeName: name,
      items: bought.map(({ item, quantity }) => `${quantity} × ${nameWithOption(item.productTitle, item.optionLabel)}`),
      why: whyWords[reason],
      note
    });
  }

  private async findOrder(theirs: Theirs) {
    const found = await this.prisma.order.findFirst({ where: theirs, select: { id: true } });

    if (!found) {
      throw new NotFoundException("Order was not found.");
    }

    return found.id;
  }
}

const orderSelect = {
  ...refundableSelect,
  orderNumber: true,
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
