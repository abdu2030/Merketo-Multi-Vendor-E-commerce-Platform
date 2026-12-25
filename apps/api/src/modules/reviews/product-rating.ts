import { Prisma, ReviewStatus } from "@prisma/client";

/** Makes everyone else who changes the reviews of a product wait, so that nobody reviews it twice and every star counts. */
export async function lockReviews(tx: Prisma.TransactionClient, productId: string) {
  await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" = ${productId} FOR NO KEY UPDATE`;
}

/** Call this after a change to the reviews of a product, in the same transaction. */
export async function countStars(tx: Prisma.TransactionClient, productId: string) {
  const { _avg, _count } = await tx.review.aggregate({ where: { productId, status: ReviewStatus.APPROVED }, _avg: { rating: true }, _count: { rating: true } });

  await tx.product.update({
    where: { id: productId },
    data: { averageRating: new Prisma.Decimal((_avg.rating ?? 0).toFixed(2)), reviewCount: _count.rating }
  });
}
