import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { NotificationType, Prisma, ReviewStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { DecideReviewDto, ListReportedReviewsDto, ReportReviewDto, ReviewDecision } from "./dto/report-review.dto";
import { countStars, lockReviews } from "./product-rating";
import { emailToWriter, writerSelect } from "./review-emails";
import { describeReview, reported, REVIEW_IS_GONE, REVIEWS_ON_A_PAGE, reviewSelect } from "./what-to-review";

/** Enough to decide. Whoever sends more can't fill the database, or the administrator's page. */
const MOST_OPEN_REPORTS = 20;

/** What an administrator does to a review, by what it looks like now. */
const changes: Record<ReviewDecision, { from: ReviewStatus; to: Prisma.ReviewUpdateManyMutationInput; needsReply?: boolean }> = {
  // An update without anything in it wouldn't find the review.
  KEEP: { from: ReviewStatus.APPROVED, to: { status: ReviewStatus.APPROVED } },
  TAKE_DOWN: { from: ReviewStatus.APPROVED, to: { status: ReviewStatus.REJECTED } },
  REMOVE_REPLY: { from: ReviewStatus.APPROVED, to: { reply: null, repliedAt: null }, needsReply: true },
  PUT_BACK: { from: ReviewStatus.REJECTED, to: { status: ReviewStatus.APPROVED, takenDownFor: null } }
};

/** Reviews that someone finds wrong. A report never hides one by itself: an administrator decides. */
@Injectable()
export class ReportedReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly emailQueue: EmailQueueService,
    private readonly notifications: NotificationsService
  ) {}

  /** Someone who reports it twice before we decide, or when it has plenty of reports, gets the same answer. It wouldn't change anything. */
  async report(userId: string | null, reviewId: string, { note, reason }: ReportReviewDto) {
    const [review, open] = await Promise.all([
      this.prisma.review.count({ where: { id: reviewId, status: ReviewStatus.APPROVED } }),
      this.prisma.reviewReport.count({ where: { reviewId } })
    ]);

    if (!review) {
      throw new NotFoundException(REVIEW_IS_GONE);
    }

    if (open < MOST_OPEN_REPORTS) {
      await this.prisma.reviewReport.createMany({ data: { reviewId, userId, reason, note }, skipDuplicates: true });
    }
  }

  /** The ones with the most reports first, or the ones that are gone, the newest first. */
  async list({ id, page = 1, show }: ListReportedReviewsDto) {
    const reviews = await this.prisma.review.findMany({
      where: { id, ...(show ? { status: ReviewStatus.REJECTED } : reported) },
      orderBy: [...(show ? [] : [{ reports: { _count: "desc" as const } }]), { createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * REVIEWS_ON_A_PAGE,
      // One more than fits, to know whether there is another page.
      take: REVIEWS_ON_A_PAGE + 1,
      select: {
        ...reviewSelect,
        status: true,
        takenDownFor: true,
        product: { select: { title: true, store: { select: { name: true, slug: true } } } },
        orderItem: { select: { ...reviewSelect.orderItem.select, orderId: true } },
        reports: { orderBy: { createdAt: "asc" }, select: { reason: true, note: true, createdAt: true } }
      }
    });

    return {
      items: reviews.slice(0, REVIEWS_ON_A_PAGE).map(({ product: { store, title }, reports, status, takenDownFor, ...review }) => ({
        ...describeReview(review),
        orderId: review.orderItem?.orderId ?? null,
        product: { title },
        store,
        reports,
        takenDownFor: status === ReviewStatus.REJECTED ? (takenDownFor ?? "") : null
      })),
      hasMore: reviews.length > REVIEWS_ON_A_PAGE
    };
  }

  async decide(adminId: string, reviewId: string, { decision, reason = "" }: DecideReviewDto) {
    const { from, needsReply, to } = changes[decision];
    const isAgainst = decision === "TAKE_DOWN" || decision === "REMOVE_REPLY";
    const review = await this.prisma.$transaction(async (tx) => {
      const found = await tx.review.findUnique({
        where: { id: reviewId },
        select: { ...writerSelect, productId: true, reports: { select: { reason: true } }, product: { select: { title: true, store: { select: { name: true, sellerProfile: { select: { userId: true } } } } } } }
      });

      if (!found) {
        throw new NotFoundException(REVIEW_IS_GONE);
      }

      await lockReviews(tx, found.productId);
      const { count } = await tx.review.updateMany({
        where: { id: reviewId, status: from, ...(needsReply ? { reply: { not: null } } : {}) },
        data: { ...to, ...(decision === "TAKE_DOWN" ? { takenDownFor: reason } : {}) }
      });

      if (!count) {
        throw new ConflictException("This review has changed in the meantime. Have another look at it.");
      }

      // They are answered. The log below keeps the reasons, and the same person can report what comes after this.
      await tx.reviewReport.deleteMany({ where: { reviewId } });
      await countStars(tx, found.productId);
      await this.auditLogs.create({ actorUserId: adminId, action: `ADMIN_REVIEW_${decision}`, entity: "Review", entityId: reviewId, metadata: { reports: found.reports.map((report) => report.reason), ...(isAgainst ? { reason } : {}) } }, tx);

      return found;
    });

    if (decision === "TAKE_DOWN") {
      await this.emailQueue.enqueue(`review-taken-down-${reviewId}-${Date.now()}`, emailToWriter(review, "TAKEN_DOWN", reason));
    }

    if (decision === "REMOVE_REPLY") {
      await this.notifications.create({
        userId: review.product.store.sellerProfile.userId,
        type: NotificationType.WARNING,
        title: `We removed your reply to a review of ${review.product.title}`,
        message: `Reason: ${reason} You can write a new one.`
      });
    }
  }
}
