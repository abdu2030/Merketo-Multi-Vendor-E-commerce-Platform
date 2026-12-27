import { apiRequest } from "./api";

const groups = ["stalls", "products", "returns", "reports", "money"] as const;
export type WorkGroup = (typeof groups)[number];

/** What someone wrote in the address. Undefined when we don't know it. */
export const groupFrom = (value?: string) => groups.find((group) => group === value);

type Money = { amountCents: number; currency: string };
type OfOrder = { orderId: string; orderNumber: string; person: string | null };

/** One thing that waits for an administrator. `since` is when someone began to wait for it. */
export type WorkThing = { id: string; since: string } & (
  | { kind: "APPLICATION"; stall: string; person: string }
  | { kind: "PRODUCT"; title: string; stall: string }
  /** `isMissing` says that it never came, so there is nothing to send back. */
  | ({ kind: "RETURN"; isMissing: boolean; why: "ASKED_US" | "NO_ANSWER" | "NO_MONEY"; stall: string } & OfOrder)
  | { kind: "REVIEW"; title: string; stall: string }
  | { kind: "CHAT"; stall: string; person: string | null }
  /** Someone paid, and their order couldn't be made. `isRefused` says that their bank sent the money back. */
  | ({ kind: "PAYMENT"; isRefused: boolean; person: string | null } & Money)
  | ({ kind: "REFUND"; isRefused: boolean } & Money & OfOrder)
  | ({ kind: "RETURNED_PAYOUT"; stall: string } & Money)
  /** All that one Friday still has to be sent. */
  | ({ kind: "PAYOUTS"; day: string; stalls: number } & Money)
);

export function getAdminWork(token: string | null, page: number, show?: WorkGroup) {
  return apiRequest<{ items: WorkThing[]; hasMore: boolean }>(`/admin/work?page=${page}${show ? `&show=${show}` : ""}`, { token });
}
