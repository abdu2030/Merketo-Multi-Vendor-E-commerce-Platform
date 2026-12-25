import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, ReviewStatus, SellerStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { PrismaService } from "../prisma/prisma.service";
import { ListSellerReviewsDto } from "./dto/seller-reviews.dto";
import { emailToWriter, writerSelect } from "./review-emails";
import { describeReview, REVIEW_IS_GONE, REVIEWS_ON_A_PAGE, reviewSelect } from "./what-to-review";

/** What buyers wrote about a stall's things, and what the stall says to it. */
@Injectable()
export class SellerReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly emailQueue: EmailQueueService
  ) {}

  /** The newest first. */
  async list(userId: string, { page = 1, show }: ListSellerReviewsDto) {
    const [reviews, unanswered] = await Promise.all([
      this.prisma.review.findMany({
        where: { ...reviewsFor(userId), ...(show ? { reply: null } : {}) },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * REVIEWS_ON_A_PAGE,
        // One more than fits, to know whether there is another page.
        take: REVIEWS_ON_A_PAGE + 1,
        select: { ...reviewSelect, product: { select: { title: true } } }
      }),
      this.prisma.review.count({ where: { ...reviewsFor(userId), reply: null } })
    ]);

    return {
      items: reviews.slice(0, REVIEWS_ON_A_PAGE).map(({ product, ...review }) => ({ ...describeReview(review), product })),
      hasMore: reviews.length > REVIEWS_ON_A_PAGE,
      unanswered
    };
  }

  /** The buyer hears about the first reply, and not about every change to it. */
  async reply(userId: string, reviewId: string, text: string) {
    const theirs = { ...reviewsFor(userId), id: reviewId };
    const { count: isFirst } = await this.prisma.review.updateMany({ where: { ...theirs, reply: null }, data: { reply: text, repliedAt: new Date() } });

    if (!isFirst && !(await this.prisma.review.updateMany({ where: theirs, data: { reply: text } })).count) {
      throw new NotFoundException(REVIEW_IS_GONE);
    }

    await this.auditLogs.create({ actorUserId: userId, action: "SELLER_REVIEW_REPLIED", entity: "Review", entityId: reviewId });

    if (isFirst) {
      const review = await this.prisma.review.findUnique({ where: { id: reviewId }, select: writerSelect });

      if (review) {
        await this.emailQueue.enqueue(`review-replied-${reviewId}`, emailToWriter(review, "REPLIED", text));
      }
    }
  }

  async removeReply(userId: string, reviewId: string) {
    if (!(await this.prisma.review.updateMany({ where: { ...reviewsFor(userId), id: reviewId }, data: { reply: null, repliedAt: null } })).count) {
      throw new NotFoundException(REVIEW_IS_GONE);
    }

    await this.auditLogs.create({ actorUserId: userId, action: "SELLER_REVIEW_REPLY_REMOVED", entity: "Review", entityId: reviewId });
  }
}

/** Without the ones that we took down, and only for a stall that is open. */
function reviewsFor(userId: string): Prisma.ReviewWhereInput {
  return { status: ReviewStatus.APPROVED, product: { store: { status: SellerStatus.APPROVED, sellerProfile: { userId, status: SellerStatus.APPROVED } } } };
}
