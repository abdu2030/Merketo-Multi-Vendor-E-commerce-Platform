import { ConflictException } from "@nestjs/common";
import { OrderStatus, Prisma, ReturnStatus } from "@prisma/client";
import { hasLeftStall } from "../orders/parcel-steps";

/**
 * What a buyer returns can't go back to a step before it was sent. A refund would then cancel it and put it on sale,
 * on top of what came back with the return. Call it with the order locked.
 */
export async function checkStaysSent(tx: Prisma.TransactionClient, itemIds: string[], next: OrderStatus) {
  if (hasLeftStall(next)) {
    return;
  }

  if (await tx.orderReturnItem.count({ where: { orderItemId: { in: itemIds }, return: { status: { not: ReturnStatus.WITHDRAWN } } } })) {
    throw new ConflictException("The buyer asked to return this, so it stays sent.");
  }
}
