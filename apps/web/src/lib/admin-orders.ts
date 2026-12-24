import { apiRequest } from "./api";
import type { BuyerOrderDetail, OrderStatus, OrderTotals } from "./orders";
import type { MoneyLeft } from "./refunds";
import type { StaffReturn } from "./returns";

/** The id is null for someone who bought without an account. */
type Buyer = { id: string | null; fullName: string; email: string };

export type AdminOrderSummary = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  totals: OrderTotals;
  placedAt: string;
  itemCount: number;
  buyer: Buyer;
};

export type AdminReturn = StaffReturn & {
  /** The buyer asked for help, or the stall keeps them waiting. */
  needsUs: boolean;
  /** What the buyer told us, and not the stall. */
  helpNote: string | null;
  /** Where this stall told its last buyer to send something. */
  sendBackTo: string | null;
};

export type AdminOrder = Omit<BuyerOrderDetail, "returns"> & {
  returns: AdminReturn[];
  buyer: Buyer;
  /** Each stall's part of the order. */
  parts: { store: { id: string; name: string; slug: string }; left: MoneyLeft }[];
  /** Refunds that didn't get through, so someone has to do something about them. */
  stuckRefundIds: string[];
};

export type AdminOrderFilters = { page?: string; refunds?: string; returns?: string; search?: string; status?: string };

/** The part of an address that remembers what someone chose. */
export function toQuery(filters: AdminOrderFilters) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();

  return query ? `?${query}` : "";
}

export function getAdminOrders(token: string, filters: AdminOrderFilters) {
  return apiRequest<{ orders: AdminOrderSummary[]; total: number; pages: number }>(`/admin/orders${toQuery(filters)}`, { token });
}

export function getAdminOrder(token: string, orderId: string) {
  return apiRequest<AdminOrder>(`/admin/orders/${orderId}`, { token });
}
