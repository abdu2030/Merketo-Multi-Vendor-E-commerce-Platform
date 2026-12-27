import { ConflictException } from "@nestjs/common";
import { Prisma, RefundDecider, ReturnStatus } from "@prisma/client";
import { returnStock } from "../products/product-stock";
import { leftWithStall, RefundableOrder } from "../refunds/what-is-left";
import { answersFor, ReturnRecord, returnsSelect, whatIsMissing } from "./what-can-come-back";

/** The return that this money is for, what the page said the buyer still waits for in it, and whether what came back goes on sale again. */
export type EndedReturn = { returnId: string; missingCents: number; restock: boolean };

/** Refuses money for a return that isn't as the page showed it. Call it with the order locked, before the refund is saved. */
export async function checkEnded(
  tx: Prisma.TransactionClient,
  { by, ended, left, orderId, storeId }: { by: RefundDecider; ended: EndedReturn; left: ReturnType<typeof leftWithStall>; orderId: string; storeId: string }
) {
  const one = await tx.orderReturn.findFirst({ ...returnsSelect, where: { ...returnsSelect.where, id: ended.returnId, orderId, storeId } });

  // Some of what never came can turn up while the page is open, and nobody pays for that.
  if (!one || by === RefundDecider.BUYER || !answersFor(by, one).includes("GIVE_BACK") || whatIsMissing(one, left).totalCents !== ended.missingCents) {
    throw new ConflictException("This return has just changed. Look at it again before you decide.");
  }

  // It has to be back at the stall. A return that ended before has put its things on sale already, or left them out on purpose.
  if (ended.restock && one.status !== ReturnStatus.ACCEPTED && !(one.sentAt && one.status !== ReturnStatus.REFUNDED)) {
    throw new ConflictException("The buyer still has it, so it can’t go on sale again.");
  }
}

/**
 * Ends the return that this money is for, and every other one that has nothing left to pay back now.
 * Call it in the same transaction as the refund, with the order locked, so that the money, the stock and the return change together.
 */
export async function endReturns(
  tx: Prisma.TransactionClient,
  { actorUserId, by, ended, left, orderId, refundId, storeId }: {
    actorUserId: string | null;
    by: RefundDecider;
    ended?: EndedReturn;
    /** What the stall could give back before this money, and what it still can. */
    left: Record<"before" | "after", ReturnType<typeof leftWithStall>>;
    orderId: string;
    refundId: string | null;
    storeId: string;
  }
) {
  const returns = await tx.orderReturn.findMany({ ...returnsSelect, where: { ...returnsSelect.where, orderId, storeId } });

  if (ended) {
    const one = returns.find(({ id }) => id === ended.returnId)!;

    // With everything that was promised, there is nothing left to ask the marketplace.
    await tx.orderReturn.update({ where: { id: one.id }, data: { ...paidBack(one, by), helpAskedAt: whatIsMissing(one, left.after).totalCents ? undefined : null } });

    if (ended.restock) {
      await putOnSale(tx, one.items, actorUserId);
    }
  }

  const done = returns.filter((one) => one.id !== ended?.returnId && whatIsMissing(one, left.before).totalCents && !whatIsMissing(one, left.after).totalCents);

  for (const one of done) {
    await tx.orderReturn.update({ where: { id: one.id }, data: { ...paidBack(one, by), helpAskedAt: null } });
  }

  if (done.length && refundId && !ended) {
    await tx.refund.update({ where: { id: refundId }, data: { returnId: done[0].id } });
  }
}

/**
 * The first delivery comes back only when the buyer keeps nothing, so no other return at that stall includes it once they keep something.
 * A return where only the delivery was missing ends. Call it with the order locked.
 */
export async function keepDelivery(tx: Prisma.TransactionClient, order: RefundableOrder & { returns: ReturnRecord[] }, kept: Pick<ReturnRecord, "id" | "storeId">) {
  const left = leftWithStall(order, kept.storeId);

  for (const one of order.returns.filter(({ deliveryCents, id, storeId }) => id !== kept.id && storeId === kept.storeId && deliveryCents)) {
    const isDone = whatIsMissing(one, left).totalCents && !whatIsMissing({ ...one, deliveryCents: 0 }, left).totalCents;

    await tx.orderReturn.update({ where: { id: one.id }, data: { deliveryCents: 0, ...(isDone && { ...paidBack(one, RefundDecider.SELLER), helpAskedAt: null }) } });
  }
}

/** How a return ends once the buyer has the money. */
export const paidBack = ({ status }: Pick<ReturnRecord, "status">, by: RefundDecider) => ({
  status: ReturnStatus.REFUNDED,
  answeredBy: by,
  answeredAt: new Date(),
  // The reason for saying no isn't true any more. Where the stall wants things sent is worth keeping for the next one.
  answer: status === ReturnStatus.REFUSED || by === RefundDecider.ADMIN ? null : undefined
});

async function putOnSale(tx: Prisma.TransactionClient, items: { orderItemId: string; quantity: number }[], actorUserId: string | null) {
  const things = await tx.orderItem.findMany({
    where: { id: { in: items.map(({ orderItemId }) => orderItemId) } },
    select: { id: true, productId: true, variantId: true }
  });
  const back = things.map(({ id, ...thing }) => ({ ...thing, quantity: items.find(({ orderItemId }) => orderItemId === id)!.quantity }));

  await returnStock(tx, back);
  await tx.inventoryLog.createMany({ data: back.map(({ quantity, ...thing }) => ({ ...thing, change: quantity, reason: "ORDER_ITEM_RETURNED", actorUserId })) });
}
