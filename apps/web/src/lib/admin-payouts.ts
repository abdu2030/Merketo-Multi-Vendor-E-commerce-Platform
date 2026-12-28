import { apiRequest } from "./api";
import type { Payout, PayoutAccount } from "./payouts";

export type AdminPayout = Omit<Payout, "account"> & {
  /** The API wants this back, so that an old page can't undo what someone else did since. */
  updatedAt: string;
  /** The bank's name for the transfer. */
  reference: string | null;
  failureReason: string | null;
  store: { name: string; slug: string; isOpen: boolean };
  /** Null once it was sent. `changedAt` is null when these are the stall's first details. */
  sendTo: { accountId: string; bank: string; holder: string; number: string; changedAt: string | null } | null;
  /** Null until it was sent for the first time. */
  sentTo: PayoutAccount | null;
};

export type AdminPayoutPage = { items: AdminPayout[]; hasMore: boolean; count: number; totalCents: number };

export function getAdminPayouts(token: string | null, page: number, sent: boolean) {
  return apiRequest<AdminPayoutPage>(`/admin/payouts?page=${page}${sent ? "&show=sent" : ""}`, { token });
}

export const markPayoutSent = (token: string, id: string, input: { accountId: string; reference?: string; updatedAt: string }) =>
  apiRequest<void>(`/admin/payouts/${id}/sent`, { method: "POST", token, body: JSON.stringify(input) });

export const markPayoutFailed = (token: string, id: string, input: { reason: string; updatedAt: string }) =>
  apiRequest<void>(`/admin/payouts/${id}/failed`, { method: "POST", token, body: JSON.stringify(input) });
