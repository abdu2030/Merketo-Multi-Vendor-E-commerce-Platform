import { apiRequest } from "./api";

/** The API counts with the same number, in modules/payouts/when.ts. */
export const DAYS_AFTER_ARRIVAL = 7;

export type PayoutAccount = {
  bank: string;
  holder: string;
  /** The last four letters or digits of the number. */
  ending: string;
  since: string;
};

/** As it is typed. The password is there because someone who finds an open computer mustn't be able to send the money to themselves. */
export type PayoutAccountForm = { bank: string; holder: string; number: string; password: string };

/** Without a day, something has to happen before anyone knows when the money comes. */
export type WaitingOrder = { orderNumber: string; placedAt: string; amountCents: number; day: string | null; waitsFor: "RETURN" | "SENDING" | null };

/** Not all of them are in the list when there are very many. */
export type WaitingOrders = { amountCents: number; count: number; orders: WaitingOrder[] };

export type Payout = {
  id: string;
  /** The Friday that it is for, such as "2027-01-01". */
  day: string;
  amountCents: number;
  status: "FAILED" | "PAID" | "PENDING";
  paidAt: string | null;
  /** Where the money went. Null until it was sent. */
  account: PayoutAccount | null;
};

export type SellerPayouts = {
  feeBasisPoints: number;
  next: WaitingOrders & { day: string };
  later: WaitingOrders;
  paidCents: number;
  /** The newest first. */
  payouts: Payout[];
};

/** What a payout is made of. The fee comes off the two others. A refund has amounts below zero, also for the fee that comes back with it. */
type Parts = { itemsCents: number; deliveryCents: number; feeCents: number };

export type StatementLine = Parts & { id: string; orderNumber: string; amountCents: number; createdAt: string };

export type PayoutStatement = Payout & {
  /** The bank's name for the transfer. */
  reference: string | null;
  failureReason: string | null;
  totals: Parts;
  lines: StatementLine[];
};

export async function getPayoutAccount(accessToken: string) {
  return (await apiRequest<{ account: PayoutAccount | null }>("/seller/payouts/account", { token: accessToken })).account;
}

export async function savePayoutAccount(accessToken: string, form: PayoutAccountForm) {
  return (await apiRequest<{ account: PayoutAccount }>("/seller/payouts/account", { method: "PUT", token: accessToken, body: JSON.stringify(form) })).account;
}

export function getSellerPayouts(accessToken: string) {
  return apiRequest<SellerPayouts>("/seller/payouts", { token: accessToken });
}

export function getSellerPayout(accessToken: string, id: string) {
  return apiRequest<PayoutStatement>(`/seller/payouts/${encodeURIComponent(id)}`, { token: accessToken });
}
