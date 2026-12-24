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
