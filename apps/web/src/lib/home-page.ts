import { ApiError, apiRequest } from "./api";
import { PublicProduct, getPublicProducts } from "./public-products";

export type SitePhoto = { url: string; width: number; height: number; alt: string };

/** A product in the main photo. It sits this far across and down the photo, from 0 to 100. */
export type SceneTag = { product: PublicProduct; x: number; y: number };

export type HomeStall = { id: string; name: string; slug: string; description?: string | null; products: PublicProduct[] };

export type HomeCollection = {
  slug: string;
  title: string;
  text: string;
  photo: SitePhoto | null;
  /** The first few. The collection's own page has them all. */
  products: PublicProduct[];
  total: number;
};

export type Collection = Omit<HomeCollection, "total">;

/** What the marketplace team chose. Anything left empty keeps the shop's usual words, photo, stalls and gifts. */
export type Home = {
  scene: { title: string; text: string; photo: SitePhoto | null; tags: SceneTag[] };
  stalls: HomeStall[];
  collections: HomeCollection[];
};

export const usualScene = {
  title: "Everything here has a maker.",
  text: "Ceramics, textiles, fashion and everyday goods from independent stalls. Fill one cart from as many as you like and pay once.",
  photo: {
    url: "/images/marketplace-hero.webp",
    width: 1440,
    height: 960,
    alt: "A maker wrapping an order in green paper on a wooden workbench, beside a striped tote, a blue tumbler and an ochre notebook"
  }
};

/** The shelves that fill themselves. A shelf is null when it couldn't be loaded. */
export type HomeShelves = { newest: PublicProduct[] | null; loved: PublicProduct[] | null };

/** Null while nobody has published anything. */
export function getHome() {
  return apiRequest<Home | null>("/home");
}

export async function getHomeShelves(): Promise<HomeShelves> {
  const [newest, loved] = await Promise.all(
    [getPublicProducts({ sort: "newest", limit: 24 }), getPublicProducts({ sort: "rating_desc", limit: 8 })].map((request) =>
      request.then(({ items }) => items).catch(() => null)
    )
  );

  return { newest, loved };
}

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
