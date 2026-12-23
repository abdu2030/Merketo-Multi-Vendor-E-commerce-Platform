import { apiRequest } from "./api";
import type { PublicProduct } from "./public-products";

type Place = { name: string; slug: string };

export type Suggestions = {
  products: Pick<PublicProduct, "title" | "slug" | "priceCents" | "hasSeveralPrices" | "currency" | "image">[];
  stalls: Place[];
  categories: Place[];
  /** Another spelling, when nothing matched what the shopper typed. */
  correctedSearch: string | null;
};

const MOST_REMEMBERED = 50;
const remembered = new Map<string, Suggestions>();

/** Remembers the last few answers, so deleting a letter doesn't ask again. */
export async function getSuggestions(text: string, signal: AbortSignal) {
  const key = text.trim().toLowerCase();
  const known = remembered.get(key);

  if (known) {
    return known;
  }

  const suggestions = await apiRequest<Suggestions>(`/search/suggestions?q=${encodeURIComponent(key)}`, { signal });

  // A request that is stopped halfway ends without an answer.
  signal.throwIfAborted();

  if (remembered.size >= MOST_REMEMBERED) {
    remembered.clear();
  }

  remembered.set(key, suggestions);

  return suggestions;
}
