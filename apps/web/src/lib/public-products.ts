import { apiRequest } from "./api";
import type { DeliveryQuote } from "./delivery";
import type { NamedStall, StallPause } from "./named-stall";
import type { Reduced } from "./sale-prices";

export type PublicProductImage = {
  id: string;
  url: string;
  altText: string | null;
  sortOrder: number;
};

export type PublicProductVariant = {
  id: string;
  /** One for each of the product's option names, in the same order. */
  optionValues: string[];
  /** Which of the product's photos shows this one, if the seller picked one. */
  imageId: string | null;
  priceCents: number;
  oldPriceCents: number | null;
  stockQuantity: number;
};

/** For a product with options, the prices are those of the cheapest one. */
export type PublicProduct = Reduced & {
  id: string;
  title: string;
  slug: string;
  description: string;
  hasSeveralPrices: boolean;
  currency: string;
  stockQuantity: number;
  tags: string[];
  averageRating: number;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  store: NamedStall & { id: string; logoUrl: string | null; pause: StallPause | null };
  image: PublicProductImage | null;
  counts: {
    variants: number;
    reviews: number;
  };
};

export type PublicProductDetail = PublicProduct & {
  images: PublicProductImage[];
  /** What a buyer chooses, such as ["Colour", "Size"]. Empty when there is nothing to choose. */
  optionNames: string[];
  variants: PublicProductVariant[];
  /** For buying one of them on its own. */
  delivery: DeliveryQuote;
};

export type ProductChoices = {
  stalls: NamedStall[];
  colours: string[];
  sizes: string[];
  /** The delivery times that at least one stall can meet, in days. */
  arrivesWithin: number[];
};

export type PublicProductsResponse = {
  items: PublicProduct[];
  /** What there is to filter by, if the request asked for it. */
  choices?: ProductChoices;
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    sort: string;
    /** What the shop looked for instead, when nothing matched the shopper's own spelling. */
    correctedSearch: string | null;
  };
};

export type PublicProductQuery = {
  /** Only these products, with commas between their ids. */
  ids?: string;
  q?: string;
  categorySlug?: string;
  storeSlug?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  inStock?: boolean;
  /** Only what costs less than usual right now. */
  sale?: boolean;
  stalls?: string[];
  colours?: string[];
  sizes?: string[];
  /** Days. Only counts together with the country in `deliverTo`. */
  arrivesWithin?: number;
  deliverTo?: string;
  withChoices?: boolean;
  sort?: string;
  page?: number;
  limit?: number;
};

export function getPublicProducts(query: PublicProductQuery = {}) {
  return apiRequest<PublicProductsResponse>(`/products${toQueryString(query)}`);
}

/** In the order of the ids, without what is no longer on sale. */
export async function getProductsByIds(ids: string[]) {
  const { items } = await getPublicProducts({ ids: ids.join(","), limit: ids.length });

  return items.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

export function getPublicProduct(slug: string, deliverTo: string) {
  return apiRequest<PublicProductDetail>(`/products/${encodeURIComponent(slug)}?deliverTo=${deliverTo}`);
}

function toQueryString(query: PublicProductQuery) {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }

    for (const item of Array.isArray(value) ? value : [value]) {
      params.append(key, String(item));
    }
  }

  const text = params.toString();

  return text ? `?${text}` : "";
}
