import { Prisma } from "@prisma/client";
import { QueuedEmailJob } from "../mail/mail.types";
import { buyerOf, contactSelect } from "../orders/order-buyer";

export const writerSelect = {
  buyer: { select: { fullName: true, email: true } },
  orderItem: { select: { order: { select: { id: true, linkKey: true, ...contactSelect } } } },
  product: { select: { title: true, store: { select: { name: true } } } }
} satisfies Prisma.ReviewSelect;

type Written = Prisma.ReviewGetPayload<{ select: typeof writerSelect }>;

/** Tells whoever wrote a review what someone else did with it. */
export function emailToWriter({ buyer, orderItem, product }: Written, news: "REPLIED" | "TAKEN_DOWN", text: string): QueuedEmailJob {
  const order = orderItem?.order;
  const { email, fullName } = buyerOf({ buyer, contactEmail: order?.contactEmail ?? null, contactName: order?.contactName ?? null });

  return {
    kind: "review-news",
    news,
    to: email,
    recipientName: fullName,
    // Reviews from before they belonged to an order have none.
    orderId: order?.id,
    linkKey: order?.linkKey ?? undefined,
    productTitle: product.title,
    storeName: product.store.name,
    text
  };
}
