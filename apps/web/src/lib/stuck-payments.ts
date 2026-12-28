import { apiRequest } from "./api";

/** Someone paid, their order couldn't be made, and their money doesn't get back to them. */
export type StuckPayment = {
  id: string;
  amountCents: number;
  currency: string;
  createdAt: string;
  buyer: { fullName: string; email: string } | null;
  whyNoOrder: string;
  /** What Stripe calls the payment, or the refund that the bank refused. */
  stripeRef: string;
  /** The bank refused the refund, so a person has to pay the buyer. For the others, we still ask Stripe every 10 minutes. */
  isRefused: boolean;
};

export function getStuckPayments(token: string | null, page: number) {
  return apiRequest<{ items: StuckPayment[]; hasMore: boolean }>(`/admin/stuck-payments?page=${page}`, { token });
}

export const settleStuckPayment = (token: string, id: string) => apiRequest<void>(`/admin/stuck-payments/${id}/settle`, { method: "POST", token });
