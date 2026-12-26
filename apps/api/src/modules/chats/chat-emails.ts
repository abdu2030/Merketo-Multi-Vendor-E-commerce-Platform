import { ChatSide, Prisma } from "@prisma/client";
import { QueuedEmailJob } from "../mail/mail.types";
import { buyerOf, contactSelect } from "../orders/order-buyer";
import { publicName } from "../reviews/what-to-review";

const person = { select: { fullName: true, email: true } } as const;

export const chatEmailSelect = {
  id: true,
  productTitle: true,
  buyer: person,
  order: { select: { orderNumber: true, linkKey: true, ...contactSelect } },
  store: { select: { name: true, sellerProfile: { select: { user: person } } } }
} satisfies Prisma.ChatSelect;

type ChatRecord = Prisma.ChatGetPayload<{ select: typeof chatEmailSelect }>;

/** Brings what one side wrote to the other. */
export function emailAboutMessages(chat: ChatRecord, reader: ChatSide, texts: string[]): QueuedEmailJob {
  return { kind: "chat-message", ...addressee(chat, reader === ChatSide.STALL), text: texts.join("\n") };
}

/** Tells one side that an administrator closed it, and why. */
export function emailAboutClosing(chat: ChatRecord, reader: ChatSide, reason: string): QueuedEmailJob {
  return { kind: "chat-closed", ...addressee(chat, reader === ChatSide.STALL), reason };
}

const buyerIn = ({ buyer, order }: ChatRecord) => buyerOf({ buyer, contactEmail: order?.contactEmail ?? null, contactName: order?.contactName ?? null });

function addressee(chat: ChatRecord, forStall: boolean) {
  const { order, productTitle, store } = chat;
  const { email, fullName } = forStall ? store.sellerProfile.user : buyerIn(chat);

  return {
    to: email,
    recipientName: fullName,
    chatId: chat.id,
    forStall,
    linkKey: forStall || chat.buyer ? undefined : (order?.linkKey ?? undefined),
    /** The other side. */
    from: forStall ? publicName(buyerIn(chat).fullName) : store.name,
    about: order ? `order ${order.orderNumber}` : (productTitle ?? "")
  };
}
