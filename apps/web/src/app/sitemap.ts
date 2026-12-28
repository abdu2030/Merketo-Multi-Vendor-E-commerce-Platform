import type { MetadataRoute } from "next";
import { apiRequest } from "@/lib/api";
import { SITE_URL } from "@/lib/site";
import "@/lib/visitor-server";

export const dynamic = "force-dynamic";

type Page = { slug: string; updatedAt?: string };
type ShopPages = { products: Page[]; stalls: Page[]; categories: Page[]; collections: Page[] };

/** Every page that shoppers may find through a search engine. When the API doesn't answer, this fails too, so search engines keep the list they had. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { categories, collections, products, stalls } = await apiRequest<ShopPages>("/sitemap");
  const toEntries = (pages: Page[], path: string) => pages.map(({ slug, updatedAt }) => ({ url: `${SITE_URL}${path}${encodeURIComponent(slug)}`, lastModified: updatedAt }));

  return [
    ...["/", "/products", "/stalls", "/about", "/returns", "/terms", "/privacy"].map((path) => ({ url: `${SITE_URL}${path}` })),
    ...toEntries(categories, "/products?categorySlug="),
    ...toEntries(collections, "/collections/"),
    ...toEntries(stalls, "/stalls/"),
    ...toEntries(products, "/products/")
  ];
}
