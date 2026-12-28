import { apiRequest } from "./api";
import type { NamedStall, StallPause } from "./named-stall";
import { type OrderAccess, orderWithLink } from "./orders";

export type ChatSide = "BUYER" | "STALL";

/** Who talks about what. */
export type ChatTopic = {
  id: string;
  /** Either an order or a product. The product has no page once it is no longer on sale. */
  about: { orderId: string | null; name: string; photo: string | null; productSlug: string | null };
  stall: NamedStall & { pause: StallPause | null };
  /** A first name and an initial. */
  buyerName: string;
  /** They closed their account, so nobody would read what the stall writes. */
  isBuyerGone: boolean;
  /** Why an administrator closed it. Null while people can write in it. */
  closedFor: string | null;
};

export type ChatMessage = { id: string; side: ChatSide; text: string; writtenAt: string };

export type ChatSummary = ChatTopic & { isUnread: boolean; last: Omit<ChatMessage, "id"> };

/** The newest messages, in the order they were written. */
export type ChatMessages = { messages: ChatMessage[]; hasEarlier: boolean };

export type SentMessage = { chatId: string; message: ChatMessage };

/** Whose messages they are, where the API keeps them, and where their pages are. */
export type ChatAccess = {
  orderPage: (about: ChatTopic["about"]) => string;
  page: string;
  path: string;
  side: ChatSide;
  token?: string | null;
};

export const buyerChats = (token: string | null): ChatAccess => ({
  orderPage: ({ orderId }) => `/dashboard/orders/${orderId}`,
  page: "/dashboard/messages",
  path: "/chats",
  side: "BUYER",
  token
});

/** For someone without an account, who only sees what is about their order. */
export function visitorChats(linkKey: string): ChatAccess {
  const { page, path } = orderWithLink(linkKey);

  return { orderPage: () => page, page: `${page}/messages`, path: `${path}/chats`, side: "BUYER" };
}

export const stallChats = (token: string | null): ChatAccess => ({
  orderPage: ({ orderId }) => `/dashboard/seller/orders#${orderId}`,
  page: "/dashboard/seller/messages",
  path: "/seller/chats",
  side: "STALL",
  token
});

/** The conversations of whoever has this order. */
export const chatsWithOrder = ({ key, token }: OrderAccess) => ("linkKey" in key ? visitorChats(key.linkKey) : buyerChats(token ?? null));

/** The person that you write to. */
export const otherSide = ({ side }: ChatAccess): ChatSide => (side === "BUYER" ? "STALL" : "BUYER");

export const nameOf = ({ buyerName, stall }: ChatTopic, side: ChatSide) => (side === "BUYER" ? buyerName : stall.name);

/** Tells the menu that something was read. */
export const CHATS_READ_EVENT = "marketo:chats-read";

export function getChats({ path, token }: ChatAccess, page: number) {
  return apiRequest<{ items: ChatSummary[]; hasMore: boolean }>(`${path}?page=${page}`, { token });
}

export function countUnreadChats(token: string) {
  return apiRequest<{ unread: number }>("/chats/unread-count", { token });
}

export function getChat({ path, token }: ChatAccess, id: string, before?: string) {
  return apiRequest<ChatSummary & ChatMessages>(`${path}/${id}${before ? `?before=${before}` : ""}`, { token });
}

export function askAboutProduct(token: string, productId: string, text: string) {
  return post<SentMessage>(buyerChats(token), `/products/${productId}`, { text });
}

export function writeAboutOrder(order: OrderAccess, storeId: string, text: string) {
  return post<SentMessage>(chatsWithOrder(order), "orderId" in order.key ? `/orders/${order.key.orderId}` : "", { storeId, text });
}

export function writeToBuyer(token: string, orderId: string, text: string) {
  return post<SentMessage>(stallChats(token), `/orders/${orderId}`, { text });
}

export function writeMessage(access: ChatAccess, id: string, text: string) {
  return post<SentMessage>(access, `/${id}/messages`, { text });
}

export async function markChatRead(access: ChatAccess, id: string, messageId: string) {
  await post(access, `/${id}/read`, { messageId });
  window.dispatchEvent(new Event(CHATS_READ_EVENT));
}

export type ChatReportReason = "RUDE" | "PAY_ELSEWHERE" | "SPAM" | "OTHER";

export const chatReportReasons: Record<ChatReportReason, string> = {
  RUDE: "It’s rude or hateful",
  PAY_ELSEWHERE: "They want to pay or be paid outside Velabro",
  SPAM: "It’s advertising, or about something else",
  OTHER: "Another reason"
};

export function reportChat(access: ChatAccess, id: string, report: { note?: string; reason: ChatReportReason }) {
  return post<void>(access, `/${id}/reports`, report);
}

/** A conversation for an administrator, with the reports that nobody decided about yet. */
export type ReportedChat = ChatTopic & { reports: { createdAt: string; note: string | null; reason: ChatReportReason; side: ChatSide }[] };

export type ChatDecision = "KEEP" | "CLOSE" | "OPEN";

export function getReportedChats(token: string | null, page: number, showsClosed: boolean) {
  return apiRequest<{ items: ReportedChat[]; hasMore: boolean }>(`/admin/chats?page=${page}${showsClosed ? "&show=closed" : ""}`, { token });
}

export function readReportedChat(token: string, id: string, before?: string) {
  return apiRequest<ReportedChat & ChatMessages>(`/admin/chats/${id}${before ? `?before=${before}` : ""}`, { token });
}

export function decideChat(token: string, id: string, decision: ChatDecision, reason?: string) {
  return apiRequest<void>(`/admin/chats/${id}/decision`, { method: "POST", token, body: JSON.stringify({ decision, reason }) });
}

function post<Answer>({ path, token }: ChatAccess, where: string, body: object) {
  return apiRequest<Answer>(`${path}${where}`, { method: "POST", token, body: JSON.stringify(body) });
}
