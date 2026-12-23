import type { Prisma } from "@prisma/client";

export type HomeContent = {
  scene: { photoId: string | null; photoAlt: string; title: string; text: string; tags: { productId: string; x: number; y: number }[] };
  storeIds: string[];
  collections: { slug: string; photoId: string | null; photoAlt: string; title: string; text: string; productIds: string[] }[];
};

/** Only this folder's code writes the column. */
export function readContent(value: Prisma.JsonValue | null) {
  return value as HomeContent | null;
}

export function listPhotoIds({ collections, scene }: HomeContent) {
  return [...new Set([scene, ...collections].flatMap(({ photoId }) => photoId ?? []))];
}

export function listProductIds({ collections, scene }: HomeContent) {
  return [...new Set([...scene.tags.map(({ productId }) => productId), ...collections.flatMap(({ productIds }) => productIds)])];
}
