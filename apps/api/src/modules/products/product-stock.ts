import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

/** Something a buyer orders. Checkouts saved before products had options have no variantId. */
export type StockItem = { productId: string; variantId?: string | null; quantity: number };

/** Takes every item out of stock and returns the first one that has run out, if any. Roll back when it does. */
export async function takeStock<Item extends StockItem>(tx: Prisma.TransactionClient, items: Item[]) {
  for (const item of inLockOrder(items)) {
    if (!(await changeStock(tx, item, -item.quantity))) {
      return item;
    }
  }

  return null;
}

/** Puts items back on sale, except an option that its seller has removed since. */
export async function returnStock(tx: Prisma.TransactionClient, items: StockItem[]) {
  for (const item of inLockOrder(items)) {
    if (!(await changeStock(tx, item, item.quantity))) {
      await tx.product.updateMany({ where: { id: item.productId }, data: { stockQuantity: { decrement: item.quantity } } });
    }
  }
}

// The stock of a product with options is the stock of all its variants, so both change together. The
// product comes first, here and when a seller saves it, because that makes everyone else wait their turn.
async function changeStock(tx: Prisma.TransactionClient, { productId, variantId }: StockItem, change: number) {
  const enough = { stockQuantity: { gte: -change } };
  const data = { stockQuantity: { increment: change } };
  const product = await tx.product.updateMany({ where: { id: productId, ...enough }, data });

  if (product.count !== 1) {
    return false;
  }

  if (variantId) {
    return (await tx.productVariant.updateMany({ where: { id: variantId, productId, ...enough }, data })).count === 1;
  }

  // Without a choice there must be nothing to choose.
  return (await tx.productVariant.count({ where: { productId } })) === 0;
}

// Updating products in the same order everywhere stops two checkouts from deadlocking each other.
function inLockOrder<Item extends StockItem>(items: Item[]) {
  return [...items].sort((a, b) => (a.productId < b.productId ? -1 : 1));
}

/**
 * Nobody else can change these products until the transaction ends. Checkouts take them in the same order.
 * New orders and carts can still point at them, in any order, so they never wait for this and this never waits for them.
 */
export async function lockProducts(tx: Prisma.TransactionClient, productIds: string[]) {
  await tx.$queryRaw`SELECT id FROM products WHERE id IN (${Prisma.join(productIds)}) ORDER BY id COLLATE "C" FOR NO KEY UPDATE`;
}

/** Someone types a new number next to the one they see. If some have been sold since, their number may be too high. */
export function assertNoneSold({ now, seen, wanted }: { now: number; seen?: number; wanted: number }) {
  if (seen !== undefined && seen !== now && wanted !== now) {
    throw new ConflictException("The number in stock has changed since you opened this page. Check it, then save again.");
  }
}
