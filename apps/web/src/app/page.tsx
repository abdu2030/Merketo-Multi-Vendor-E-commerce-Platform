import type { Metadata } from "next";
import { HomeView } from "@/components/home/home-view";
import { ShopFrame } from "@/components/shop/shop-frame";
import { getCategories } from "@/lib/categories";
import { getHome, getHomeShelves } from "@/lib/home-page";
import { describePage, HOME_TITLE } from "@/lib/site";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const metadata: Metadata = { ...describePage({ title: HOME_TITLE, path: "/" }), title: { absolute: HOME_TITLE } };

export default async function HomePage() {
  const [home, shelves, categories] = await Promise.all([
    // The usual page is better than none.
    getHome().catch(() => null),
    getHomeShelves(),
    getCategories().catch(() => undefined)
  ]);

  return (
    <ShopFrame categories={categories}>
      <HomeView home={home} shelves={shelves} />
    </ShopFrame>
  );
}
