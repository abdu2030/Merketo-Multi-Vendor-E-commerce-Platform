import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

const FILTERS = ["q", "sort", "minPrice", "maxPrice", "inStock", "stall", "colour", "size", "arrivesWithin"];

/**
 * Filters make endless versions of the same lists, so search engines are asked to skip them.
 * Private pages aren't named here: they say themselves that they shouldn't be listed, which only works when search engines may open them.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: FILTERS.map((name) => `/*?*${name}=`) }, sitemap: `${SITE_URL}/sitemap.xml` };
}
