import { apiRequest } from "./api";

export type UserRole = "BUYER" | "PENDING_SELLER" | "SELLER" | "ADMIN" | "SUPPORT";
export type SellerStatus = "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
export type ProductStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "ARCHIVED";
export type OrderStatus = "PENDING" | "PAID" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED";

export type AdminDashboardStats = {
  generatedAt: string;
  users: {
    total: number;
    byRole: Record<UserRole, number>;
  };
  sellers: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
    suspended: number;
    byStatus: Record<SellerStatus, number>;
  };
  products: {
    total: number;
    approved: number;
    pendingReview: number;
    draft: number;
    rejected: number;
    archived: number;
    byStatus: Record<ProductStatus, number>;
  };
  orders: {
    total: number;
    pending: number;
    paid: number;
    processing: number;
    shipped: number;
    delivered: number;
    cancelled: number;
    refunded: number;
    byStatus: Record<OrderStatus, number>;
  };
  revenue: {
    totalPaidCents: number;
    currency: string;
    paidPaymentCount: number;
    byCurrency: Array<{
      currency: string;
      totalCents: number;
      paymentCount: number;
    }>;
  };
  /** Refunds that didn't get through, so that someone has to look at them. */
  stuckRefunds: number;
  /** People who paid and have no order, and whose money doesn't get back to them. */
  stuckPayments: number;
  /** Returns that the buyer asked us to look at, or that a stall leaves waiting. */
  waitingReturns: number;
  /** Reviews that someone reported, and nobody decided about yet. */
  reportedReviews: number;
  reportedChats: number;
  /** What went wrong in the shop, and nobody has solved yet. */
  problems: number;
  /** Payouts that a stall doesn't have yet. */
  unsentPayouts: number;
  /** How many decisions those are: someone sends a whole Friday at once, and looks at each one that came back. */
  payoutTasks: number;
  pendingApprovals: {
    sellerApplications: number;
    products: number;
    total: number;
  };
};

export function getAdminDashboardStats(accessToken: string) {
  return apiRequest<AdminDashboardStats>("/admin/dashboard/stats", {
    token: accessToken
  });
}
