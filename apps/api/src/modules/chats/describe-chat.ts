import { ChatMessage, ChatSide, Prisma, ProductStatus, SellerStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { publicName } from "../reviews/what-to-review";
import { stallNameSelect } from "../stalls/stall-name";
import { findPause, pauseSelect } from "../stalls/stall-pause";

/** A conversation in a list, with the last thing that someone wrote. */
export const chatSelect = {
  id: true,
  storeId: true,
  productTitle: true,
  buyerWroteAt: true,
  stallWroteAt: true,
  buyerReadAt: true,
  stallReadAt: true,
  closedAt: true,
  closedFor: true,
  store: { select: { ...stallNameSelect, ...pauseSelect, openedAt: true, status: true, sellerProfile: { select: { status: true } } } },
  buyer: { select: { closedAt: true, fullName: true } },
  product: { select: { slug: true, status: true, category: { select: { isActive: true } }, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } } },
  order: {
    select: {
      id: true,
      orderNumber: true,
      contactName: true,
      items: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { productImage: true, storeId: true } }
    }
  },
  messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { side: true, text: true, createdAt: true } }
} satisfies Prisma.ChatSelect;

const messageSelect = { id: true, side: true, text: true, createdAt: true } satisfies Prisma.ChatMessageSelect;

const MESSAGES_ON_A_PAGE = 30;

type ChatRecord = Prisma.ChatGetPayload<{ select: typeof chatSelect }>;

/** Who talks about what. A stall reads "Sara K.", as with reviews. The order has the whole name. */
export function describeTopic(chat: ChatRecord) {
  return {
    id: chat.id,
    about: aboutWhat(chat),
    stall: { name: chat.store.name, slug: chat.store.slug, awningColor: chat.store.awningColor, pause: findPause(chat.store) },
    buyerName: publicName(chat.buyer?.fullName ?? chat.order?.contactName ?? ""),
    /** They closed their account, so nobody reads what the stall writes. */
    isBuyerGone: Boolean(chat.buyer?.closedAt),
    /** Why an administrator closed it. Null while people can write in it. */
    closedFor: chat.closedAt && (chat.closedFor ?? "")
  };
}

/** The way one side sees it in a list. */
export function describeChat(chat: ChatRecord, side: ChatSide) {
  const { buyerReadAt, buyerWroteAt, stallReadAt, stallWroteAt } = chat;
  const [wroteAt, readAt] = side === ChatSide.BUYER ? [stallWroteAt, buyerReadAt] : [buyerWroteAt, stallReadAt];
  const [last] = chat.messages;

  return {
    ...describeTopic(chat),
    isUnread: Boolean(wroteAt && (!readAt || wroteAt > readAt)),
    last: { side: last.side, text: last.text, writtenAt: last.createdAt }
  };
}

function aboutWhat({ order, product, productTitle, store, storeId }: ChatRecord) {
  if (order) {
    const [first] = order.items.filter((item) => item.storeId === storeId);

    return { orderId: order.id, name: `Order ${order.orderNumber}`, photo: first?.productImage ?? null, productSlug: null };
  }

  const isInShop = product?.status === ProductStatus.APPROVED && product.category.isActive && store.openedAt !== null && store.status === SellerStatus.APPROVED && store.sellerProfile.status === SellerStatus.APPROVED;

  return {
    orderId: null,
    name: productTitle ?? "",
    photo: product?.images[0]?.url ?? null,
    // Only while its page is still there.
    productSlug: isInShop ? product.slug : null
  };
}

/** The newest messages, or the ones before a message, in the order they were written. */
export async function readMessages(prisma: PrismaService, chatId: string, before?: string) {
  const messages = await prisma.chatMessage.findMany({
    where: { chatId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    // One more than fits, to know whether there are earlier ones.
    take: MESSAGES_ON_A_PAGE + 1,
    select: messageSelect
  });

  return { messages: messages.slice(0, MESSAGES_ON_A_PAGE).reverse().map(describeMessage), hasEarlier: messages.length > MESSAGES_ON_A_PAGE };
}

export function describeMessage({ createdAt, id, side, text }: Pick<ChatMessage, "createdAt" | "id" | "side" | "text">) {
  return { id, side, text, writtenAt: createdAt };
}
