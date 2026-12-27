import { apiRequest } from "./api";
import type { ChatMessages } from "./chats";
import { changeOrder, OrderAccess } from "./orders";
import type { MoneyLeft } from "./refunds";

export type ReturnReason = "FAULTY" | "NOT_AS_SHOWN" | "WRONG_THING" | "DOES_NOT_FIT" | "CHANGED_MIND" | "NOT_ARRIVED";

export type OrderReturn = {
  id: string;
  storeId: string;
  reason: ReturnReason;
  /** In the buyer's words. */
  note: string | null;
  photos: ReturnPhoto[];
  items: { itemId: string; quantity: number; amountCents: number }[];
  /** What the buyer gets back for it, with what they got so far, and with the part that they still wait for. */
  amountCents: number;
  refundCents: number;
  missing: MoneyLeft;
  /** The stall is to blame, so it pays to get it back. */
  stallPays: boolean;
  status: "ASKED" | "ACCEPTED" | "SENT" | "REFUNDED" | "REFUSED" | "WITHDRAWN";
  /** Where to send it, or why not. */
  answer: string | null;
  answeredBy: "BUYER" | "SELLER" | "ADMIN" | null;
  /** The last day the stall has to answer. Null once it has. */
  answerBy: string | null;
  /** The last day to send it, while the buyer can. */
  sendBy: string | null;
  courier: string | null;
  trackingNumber: string | null;
  trackingPage: string | null;
  sentAt: string | null;
  canAskForHelp: boolean;
  /** The things that never came, as far as we know, and that the buyer can say are here now. */
  mayStillCome: string[];
  helpAskedAt: string | null;
  createdAt: string;
};

export type ReturnPhoto = { id: string; url: string };

/** What a buyer can return to one stall. */
export type Returnable = {
  storeId: string;
  /** Comes back too when the stall is to blame and the buyer keeps nothing. */
  deliveryCents: number;
  items: {
    itemId: string;
    /** What the buyer gets back for one of them, for two, and so on. */
    amountsCents: number[];
    /** The last day. Null while it hasn't arrived. */
    until: string | null;
    /** It should have been there by now, so the buyer can say that it never came. */
    canBeMissing: boolean;
  }[];
};

export type ReturnWish = {
  storeId: string;
  items: { itemId: string; quantity: number }[];
  reason: ReturnReason;
  note?: string;
  photoIds: string[];
  /** What the page showed. */
  amountCents: number;
};

/** The ones that are the stall's doing come first. Then the stall pays for the postage. */
export const reasons: { fromStall: boolean; label: string; value: ReturnReason }[] = [
  { fromStall: true, label: "It’s damaged or doesn’t work", value: "FAULTY" },
  { fromStall: true, label: "It’s not what the page showed", value: "NOT_AS_SHOWN" },
  { fromStall: true, label: "I got the wrong thing", value: "WRONG_THING" },
  { fromStall: true, label: "It never arrived", value: "NOT_ARRIVED" },
  { fromStall: false, label: "It doesn’t fit", value: "DOES_NOT_FIT" },
  { fromStall: false, label: "I changed my mind", value: "CHANGED_MIND" }
];

/** What the buyer gets back. The API works it out in the same way, and only accepts the same amount. */
export function priceReturn(offer: Returnable, chosen: ReturnWish["items"], reason?: ReturnReason) {
  const price = ({ itemId, quantity }: ReturnWish["items"][number]) => offer.items.find((item) => item.itemId === itemId)?.amountsCents[quantity - 1] ?? 0;
  const keepsNothing = offer.items.every(({ amountsCents, itemId }) => chosen.some((one) => one.itemId === itemId && one.quantity === amountsCents.length));
  const deliveryCents = keepsNothing && reasons.some(({ fromStall, value }) => fromStall && value === reason) ? offer.deliveryCents : 0;

  return { deliveryCents, amountCents: chosen.reduce((total, one) => total + price(one), deliveryCents) };
}

/** It never came, so there is nothing to send back. */
export const isMissing = ({ reason }: { reason: ReturnReason }) => reason === "NOT_ARRIVED";

/** Something the buyer still waits for, whatever the stall says about it. */
export const isStillMissing = (one: OrderReturn) => one.mayStillCome.length > 0 && one.answeredBy !== "ADMIN";

/** The buyer asked the marketplace to decide, and it hasn't yet. */
export const isWithUs = (one: OrderReturn) => (one.status === "REFUSED" || one.status === "REFUNDED") && one.answeredBy === "SELLER" && one.helpAskedAt !== null;

/** What the returns of an order are called together. */
export const nameReturns = (returns: OrderReturn[]) => (returns.every(isMissing) ? "What hasn’t arrived" : "Returns");

/** The buyer waits for an answer, for a parcel or for the money. */
export const isOpen = ({ status }: OrderReturn) => status === "ASKED" || status === "ACCEPTED" || status === "SENT";

/** The buyer waits for the stall: for an answer, or for the money. */
export const needsAnswer = ({ status }: OrderReturn) => status === "ASKED" || status === "SENT";

export const askForReturn = (access: OrderAccess, wish: ReturnWish) => changeOrder(access, "returns", wish);
export const addReturnPhoto = (access: OrderAccess, file: string) => changeOrder<ReturnPhoto>(access, "returns/photos", { file });

export type Answer = "GIVE_BACK" | "SEND_BACK" | "REFUSE";

/** A return for a seller or an administrator, with what they can answer to it now. */
export type StaffReturn = OrderReturn & { answers: Answer[] };

export type SellerReturns = {
  /** The ones that wait for someone come first, the oldest at the top. */
  returns: (StaffReturn & { orderId: string })[];
  /** Where you told the last buyer to send something. */
  sendBackTo: string | null;
};

export type ReturnAnswer = {
  how: "SEND_BACK" | "REFUSE";
  /** What the page showed. */
  status: OrderReturn["status"];
  /** Where to send it, or why not. */
  text: string;
};

export const getSellerReturns = (token: string) => apiRequest<SellerReturns>("/seller/returns", { token });

/** What the buyer and the stall wrote about the order, while an administrator has to decide. */
export function readDisputeMessages(token: string, returnId: string, before?: string) {
  return apiRequest<ChatMessages>(`/admin/returns/${returnId}/messages${before ? `?before=${before}` : ""}`, { token });
}

export function answerReturn(by: "seller" | "admin", token: string, returnId: string, answer: ReturnAnswer) {
  return apiRequest<void>(`/${by}/returns/${returnId}/answer`, { method: "POST", token, body: JSON.stringify(answer) });
}
