import { Injectable } from "@nestjs/common";
import {
  OrderStatus,
  PaymentStatus,
  PayoutStatus,
  ProductStatus,
  Role,
  SellerApplicationStatus,
  SellerStatus
} from "@prisma/client";
import { reportedChat } from "../chats/whose-chat";
import { unsentPayout } from "../payouts/admin-payouts.service";
import { PrismaService } from "../prisma/prisma.service";
import { stuckRefund } from "../refunds/what-is-left";
import { stuckWithoutOrder } from "../refunds/without-order";
import { needsMarketplace } from "../returns/what-can-come-back";
import { reported } from "../reviews/what-to-review";

@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats() {
    const [
      usersByRole,
      sellersByStatus,
      productsByStatus,
      ordersByStatus,
      paidRevenueByCurrency,
      pendingSellerApplications,
      stuckRefunds,
      stuckPayments,
      waitingReturns,
      reportedReviews,
      reportedChats,
      problems,
      payoutsByDay
    ] = await Promise.all([
      this.prisma.user.groupBy({
        by: ["role"],
        _count: { _all: true }
      }),
      this.prisma.sellerProfile.groupBy({
        by: ["status"],
        _count: { _all: true }
      }),
      this.prisma.product.groupBy({
        by: ["status"],
        _count: { _all: true }
      }),
      this.prisma.order.groupBy({
        by: ["status"],
        _count: { _all: true }
      }),
      this.prisma.payment.groupBy({
        by: ["currency"],
        // What someone paid for an order that couldn't be made goes back to them.
        where: { status: PaymentStatus.PAID, refundReason: null },
        _sum: { amountCents: true },
        _count: { _all: true },
        orderBy: { currency: "asc" }
      }),
      this.prisma.sellerApplication.count({
        where: { status: SellerApplicationStatus.PENDING }
      }),
      this.prisma.refund.count({ where: stuckRefund }),
      this.prisma.payment.count({ where: stuckWithoutOrder() }),
      this.prisma.orderReturn.count({ where: needsMarketplace() }),
      this.prisma.review.count({ where: reported }),
      this.prisma.chat.count({ where: reportedChat }),
      this.prisma.problem.count(),
      this.prisma.payout.groupBy({ by: ["status", "dueOn", "currency"], where: unsentPayout, _count: { _all: true } })
    ]);
    // A payment that went back completely isn't counted at all.
    const givenBack = await Promise.all(
      paidRevenueByCurrency.map(({ currency }) =>
        this.prisma.refund.aggregate({ where: { order: { payment: { currency, status: PaymentStatus.PAID } } }, _sum: { amountCents: true } })
      )
    );

    const userCounts = countBy(Object.values(Role), usersByRole, "role");
    const sellerCounts = countBy(Object.values(SellerStatus), sellersByStatus, "status");
    const productCounts = countBy(Object.values(ProductStatus), productsByStatus, "status");
    const orderCounts = countBy(Object.values(OrderStatus), ordersByStatus, "status");
    const revenueByCurrency = paidRevenueByCurrency.map((row, index) => ({
      currency: row.currency,
      totalCents: (row._sum.amountCents ?? 0) - (givenBack[index]._sum.amountCents ?? 0),
      paymentCount: row._count._all
    }));
    const primaryRevenue = revenueByCurrency.find((row) => row.currency === "USD")
      ?? revenueByCurrency[0]
      ?? { currency: "USD", totalCents: 0, paymentCount: 0 };

    return {
      generatedAt: new Date().toISOString(),
      users: {
        total: totalCount(userCounts),
        byRole: userCounts
      },
      sellers: {
        total: totalCount(sellerCounts),
        approved: sellerCounts.APPROVED,
        pending: sellerCounts.PENDING,
        rejected: sellerCounts.REJECTED,
        suspended: sellerCounts.SUSPENDED,
        byStatus: sellerCounts
      },
      products: {
        total: totalCount(productCounts),
        approved: productCounts.APPROVED,
        pendingReview: productCounts.PENDING_REVIEW,
        draft: productCounts.DRAFT,
        rejected: productCounts.REJECTED,
        archived: productCounts.ARCHIVED,
        byStatus: productCounts
      },
      orders: {
        total: totalCount(orderCounts),
        pending: orderCounts.PENDING,
        paid: orderCounts.PAID,
        processing: orderCounts.PROCESSING,
        shipped: orderCounts.SHIPPED,
        delivered: orderCounts.DELIVERED,
        cancelled: orderCounts.CANCELLED,
        refunded: orderCounts.REFUNDED,
        byStatus: orderCounts
      },
      revenue: {
        totalPaidCents: primaryRevenue.totalCents,
        currency: primaryRevenue.currency,
        paidPaymentCount: primaryRevenue.paymentCount,
        byCurrency: revenueByCurrency
      },
      stuckRefunds,
      stuckPayments,
      waitingReturns,
      reportedReviews,
      reportedChats,
      problems,
      unsentPayouts: payoutsByDay.reduce((total, { _count }) => total + _count._all, 0),
      // Someone sends all of a Friday at once, and looks at each one that came back.
      payoutTasks: payoutsByDay.reduce((total, { _count, status }) => total + (status === PayoutStatus.FAILED ? _count._all : 1), 0),
      pendingApprovals: {
        sellerApplications: pendingSellerApplications,
        products: productCounts.PENDING_REVIEW,
        total: pendingSellerApplications + productCounts.PENDING_REVIEW
      }
    };
  }
}

type GroupedCount<T extends string, K extends string> = {
  _count: { _all: number };
} & { [P in K]: T };

function countBy<T extends string, K extends string>(
  keys: T[],
  rows: Array<GroupedCount<T, K>>,
  field: K
) {
  const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<T, number>;

  for (const row of rows) {
    counts[row[field]] = row._count._all;
  }

  return counts;
}

function totalCount(counts: Record<string, number>) {
  return Object.values(counts).reduce((total, count) => total + count, 0);
}
