import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { NotificationsService } from "../notifications/notifications.service";
import { Theirs } from "../orders/order-buyer";
import { PrismaService } from "../prisma/prisma.service";
import { WriteReviewDto } from "./dto/write-review.dto";
import { countStars, lockReviews } from "./product-rating";
import { canBeReviewed, hasSize, publicName, stallOf, writtenBy } from "./what-to-review";

const MOST_PHOTOS_OF_A_THING = 12;

/** What people write about the things they bought, from the order that these are in. */
@Injectable()
export class BuyerReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly cloudinary: CloudinaryService,
    private readonly notifications: NotificationsService
  ) {}

  /** Keeps a photo until the buyer posts the review that it belongs to. */
  async addPhoto(theirs: Theirs, itemId: string, file: string) {
    await findBought(this.prisma, theirs, itemId);

    if ((await this.prisma.reviewPhoto.count({ where: { orderItemId: itemId } })) >= MOST_PHOTOS_OF_A_THING) {
      throw new ConflictException("You’ve added too many photos of this already.");
    }

    // Everyone can read this address, so it doesn't say which order it belongs to.
    const { publicId, url } = await this.cloudinary.uploadImage(file, "reviews");

    return this.prisma.reviewPhoto.create({ data: { orderItemId: itemId, publicId, url }, select: { id: true, url: true } });
  }

  async write(theirs: Theirs, { comment, fit, itemId, photoIds, rating, usualSize }: WriteReviewDto) {
    const item = await this.prisma.$transaction(async (tx) => {
      const item = await findBought(tx, theirs, itemId);
      const { order, productId } = item;
      const email = order.buyer?.email ?? order.contactEmail ?? "";

      await lockReviews(tx, productId);

      if (await tx.store.count({ where: { id: item.storeId, ...stallOf(email) } })) {
        throw new ForbiddenException("You can’t review your own products.");
      }

      if (await tx.review.count({ where: { productId, ...writtenBy(email) } })) {
        throw new ConflictException("You’ve already reviewed this.");
      }

      const { id } = await tx.review.create({
        data: { productId, buyerId: order.buyerId, orderItemId: itemId, rating, comment, ...(hasSize(item.optionLabel) ? { fit, usualSize } : {}) },
        select: { id: true }
      });
      const attached = await tx.reviewPhoto.updateMany({ where: { id: { in: photoIds }, orderItemId: itemId, reviewId: null }, data: { reviewId: id } });

      if (attached.count !== photoIds.length) {
        throw new BadRequestException("One of the photos is gone. Please add it again.");
      }

      await countStars(tx, productId);
      await this.auditLogs.create({
        actorUserId: order.buyerId,
        action: "BUYER_REVIEW_CREATED",
        entity: "Review",
        entityId: id,
        metadata: { productId, orderItemId: itemId, orderId: item.orderId, rating, photos: photoIds.length }
      }, tx);

      return item;
    });

    await this.notifications.create({
      userId: item.store.sellerProfile.userId,
      type: NotificationType.ORDER,
      title: `${publicName(item.order.buyer?.fullName ?? item.order.contactName ?? "")} reviewed ${item.productTitle}`,
      message: `They gave it ${rating} of 5 stars.`,
      // Once, or someone who deletes and writes it again could fill the stall's inbox.
      idempotencyKey: `review-created-${itemId}`
    });
  }
}

async function findBought(db: Prisma.TransactionClient, theirs: Theirs, itemId: string) {
  const item = await db.orderItem.findFirst({ where: { id: itemId, order: theirs }, select: boughtSelect });

  if (!item) {
    throw new NotFoundException("That isn’t in this order.");
  }

  if (!canBeReviewed(item.sellerFulfillmentStatus)) {
    throw new ConflictException("You can review something once the stall has sent it.");
  }

  return item;
}

const boughtSelect = {
  orderId: true,
  productId: true,
  productTitle: true,
  storeId: true,
  optionLabel: true,
  sellerFulfillmentStatus: true,
  order: { select: { buyerId: true, contactEmail: true, contactName: true, buyer: { select: { email: true, fullName: true } } } },
  store: { select: { sellerProfile: { select: { userId: true } } } }
} satisfies Prisma.OrderItemSelect;
