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

export function getSellerPayouts(accessToken: string) {
  return apiRequest<SellerPayouts>("/seller/payouts", { token: accessToken });
}
