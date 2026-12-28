import { Prisma } from "@prisma/client";

export const MOST_PHOTOS = 12;

type Arrangement = { photoOrder?: string[]; removedPhotoIds?: string[] };

/**
 * Puts the photos of a locked product in the seller's order, and gives back the ones they removed. Photos that the seller
 * didn't mention stay, at the end. They may have been added on another device.
 */
export async function arrangePhotos(tx: Prisma.TransactionClient, productId: string, { photoOrder = [], removedPhotoIds = [] }: Arrangement) {
  const photos = await tx.productImage.findMany({
    where: { productId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, publicId: true, sortOrder: true, url: true }
  });
  const place = ({ id }: { id: string }) => (photoOrder.includes(id) ? photoOrder.indexOf(id) : photoOrder.length);
  const isRemoved = ({ id }: { id: string }) => removedPhotoIds.includes(id);
  const removed = photos.filter(isRemoved);
  const kept = photos.filter((photo) => !isRemoved(photo)).sort((a, b) => place(a) - place(b));

  await tx.productImage.deleteMany({ where: { id: { in: removed.map(({ id }) => id) } } });

  for (const [sortOrder, photo] of kept.entries()) {
    if (photo.sortOrder !== sortOrder) {
      await tx.productImage.update({ where: { id: photo.id }, data: { sortOrder } });
    }
  }

  return { keptCount: kept.length, removed };
}
