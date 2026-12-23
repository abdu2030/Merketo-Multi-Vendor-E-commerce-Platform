import { ApiError, apiRequest } from "./api";
import type { PublicProduct } from "./public-products";

export type SitePhoto = { url: string; width: number; height: number; alt: string };

export type Collection = { slug: string; title: string; text: string; photo: SitePhoto | null; products: PublicProduct[] };

/** Null when there is no such collection. */
export async function getCollection(slug: string) {
  try {
    return await apiRequest<Collection>(`/home/collections/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }

    throw error;
  }
}
