import type { Prisma } from "@prisma/client";
import type { HomeContentDto } from "./dto/home-content.dto";

export type HomeContent = {
  scene: { photoId: string | null; photoAlt: string; title: string; text: string; tags: { productId: string; x: number; y: number }[] };
  storeIds: string[];
  collections: { slug: string; photoId: string | null; photoAlt: string; title: string; text: string; productIds: string[] }[];
};

/** Nothing chosen: the shop shows its usual photo, words, stalls and gifts. */
export const usualHome: HomeContent = {
  scene: { photoId: null, photoAlt: "", title: "", text: "", tags: [] },
  storeIds: [],
  collections: []
};

/** Only this service writes the column, and always through toHomeContent. */
export function readContent(value: Prisma.JsonValue | null) {
  return value as HomeContent | null;
}

export function toHomeContent({ collections, scene, storeIds }: HomeContentDto): HomeContent {
  const slugs = new Set<string>();
  // Addresses that exist already come first, so that a new collection can't take one of them.
  const kept = collections.map(({ slug }) => (slug && !slugs.has(slug) ? (slugs.add(slug), slug) : null));

  return {
    scene: {
      ...toPhoto(scene),
      title: scene.title.trim(),
      text: scene.text.trim(),
      tags: scene.tags.map(({ productId, x, y }) => ({ productId, x, y }))
    },
    storeIds,
    collections: collections.map(({ productIds, text, title, ...collection }, index) => ({
      slug: kept[index] ?? createSlug(title, slugs),
      ...toPhoto(collection),
      title: title.trim(),
      text: text.trim(),
      productIds
    }))
  };
}

export function listPhotoIds({ collections, scene }: HomeContent) {
  return [...new Set([scene, ...collections].flatMap(({ photoId }) => photoId ?? []))];
}

export function listProductIds({ collections, scene }: HomeContent) {
  return [...new Set([...scene.tags.map(({ productId }) => productId), ...collections.flatMap(({ productIds }) => productIds)])];
}

function toPhoto({ photoAlt, photoId }: { photoAlt?: string; photoId?: string | null }) {
  return { photoId: photoId ?? null, photoAlt: photoId ? (photoAlt ?? "").trim() : "" };
}

function createSlug(title: string, taken: Set<string>) {
  // Titles in other alphabets have no letters to use here.
  const base = title.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "collection";
  let slug = base;

  for (let number = 2; taken.has(slug); number += 1) {
    slug = `${base}-${number}`;
  }

  taken.add(slug);

  return slug;
}
