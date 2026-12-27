import { Prisma } from "@prisma/client";

/** What the marketplace keeps of a price until an administrator says something else, in hundredths of a percent. It takes nothing of what a stall charges for delivery. */
export const USUAL_FEE = 1_000;

type Rate = { basisPoints: number; categoryId: string | null };

export const feeOn = (soldCents: number, basisPoints: number) => Math.round((soldCents * basisPoints) / 10_000);

/** This category, the one that it is in, and so on. */
export function* upFrom(categoryId: string, parents: Map<string, string | null>) {
  const seen = new Set<string>();

  for (let id: string | null | undefined = categoryId; id && !seen.has(id); id = parents.get(id)) {
    seen.add(id);
    yield id;
  }
}

/** A category without its own fee has the one of the category that it is in, and in the end the usual one. */
export function feesByCategory(rates: Rate[], categories: { id: string; parentId: string | null }[]) {
  const own = new Map(rates.map(({ basisPoints, categoryId }) => [categoryId, basisPoints]));
  const parents = new Map(categories.map(({ id, parentId }) => [id, parentId]));

  return (categoryId: string) => {
    for (const id of upFrom(categoryId, parents)) {
      const fee = own.get(id);

      if (fee !== undefined) {
        return fee;
      }
    }

    return own.get(null) ?? USUAL_FEE;
  };
}

/** The fee for each of these products, as it is right now. */
export async function findFees(db: Prisma.TransactionClient, productIds: string[]) {
  const [rates, categories, products] = await Promise.all([
    db.feeRate.findMany({ select: { basisPoints: true, categoryId: true } }),
    db.category.findMany({ select: { id: true, parentId: true } }),
    db.product.findMany({ where: { id: { in: productIds } }, select: { id: true, categoryId: true } })
  ]);
  const feeOf = feesByCategory(rates, categories);

  return new Map(products.map(({ categoryId, id }) => [id, feeOf(categoryId)]));
}
