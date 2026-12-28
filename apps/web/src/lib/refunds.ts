import { apiRequest } from "./api";

/** Money that a buyer gets back from one stall. */
export type Refund = {
  id: string;
  storeId: string;
  decidedBy: "BUYER" | "SELLER" | "ADMIN";
  /** Null when the buyer cancelled it themselves. */
  reason: string | null;
  amountCents: number;
  /** FAILED means that the bank refused it, so someone has to pay the buyer another way. */
  status: "OWED" | "SENT" | "FAILED";
  createdAt: string;
  sentAt: string | null;
};

export type RefundedItem = { itemId: string; amountCents: number; /** Where the page said it was. */ status: string };

/** What the buyer paid one stall and still can get back, with their discount and tax counted in. */
export type MoneyLeft = {
  totalCents: number;
  deliveryCents: number;
  items: { itemId: string; amountCents: number }[];
};

export type GiveBackChoice = {
  items: RefundedItem[];
  deliveryCents: number;
  /** What the page showed, so nobody gives the same money back twice. */
  leftCents: number;
  reason: string;
  /** The return that this money is for, what the page showed that the buyer still waits for, and whether what came back can be sold again. */
  endsReturn?: { returnId: string; missingCents: number; restock: boolean };
};

const send = (path: string, token: string, body: unknown) => apiRequest<void>(path, { method: "POST", token, body: JSON.stringify(body) });

export function giveBackAsSeller(token: string, orderId: string, choice: GiveBackChoice) {
  return send(`/seller/orders/${orderId}/refunds`, token, choice);
}

export function giveBackAsAdmin(token: string, orderId: string, storeId: string, choice: GiveBackChoice) {
  return send(`/admin/orders/${orderId}/refunds`, token, { storeId, ...choice });
}

export function settleRefund(token: string, orderId: string, refundId: string, how: "AGAIN" | "ANOTHER_WAY") {
  return send(`/admin/orders/${orderId}/refunds/${refundId}/settle`, token, { how });
}
