import { Prisma, ProductStatus } from "@prisma/client";

/** How close a product is to the shop. One that is put away doesn't count. */
const nearestFirst: ProductStatus[] = [ProductStatus.APPROVED, ProductStatus.PENDING_REVIEW, ProductStatus.REJECTED, ProductStatus.DRAFT];

/** What a new stall has of everything that it needs before it can open. */
export async function findSetup(db: Prisma.TransactionClient, storeId: string) {
  const { _count, bannerUrl, products } = await db.store.findUniqueOrThrow({
    where: { id: storeId },
    select: {
      bannerUrl: true,
      products: {
        where: { status: { in: nearestFirst } },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        select: { id: true, title: true, status: true }
      },
      _count: { select: { deliveryRates: true, payoutAccounts: true } }
    }
  });
  const [product = null] = products.sort((a, b) => nearestFirst.indexOf(a.status) - nearestFirst.indexOf(b.status));

  return {
    hasPhoto: bannerUrl !== null,
    hasDelivery: _count.deliveryRates > 0,
    hasAccount: _count.payoutAccounts > 0,
    /** The one that is closest to the shop. */
    product
  };
}

export type Setup = Awaited<ReturnType<typeof findSetup>>;

export function isReady({ hasAccount, hasDelivery, hasPhoto, product }: Setup) {
  return hasPhoto && hasDelivery && hasAccount && product?.status === ProductStatus.APPROVED;
}
