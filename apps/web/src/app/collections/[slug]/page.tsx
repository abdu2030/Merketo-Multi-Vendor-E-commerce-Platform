import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CollectionView } from "@/components/home/collection";
import { ShopFrame } from "@/components/shop/shop-frame";
import { getCategories } from "@/lib/categories";
import { getCollection } from "@/lib/home-page";
import { describePage } from "@/lib/site";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type Props = { params: Promise<{ slug: string }> };

// The title and the page ask for the same collection, so ask the API once.
const findCollection = cache(getCollection);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const collection = await findCollection((await params).slug).catch(() => null);

  if (!collection) {
    return { title: "Collection" };
  }

  const { photo, products, slug, text, title } = collection;

  return describePage({ title, description: text, path: `/collections/${slug}`, photo: photo?.url ?? products[0]?.image?.url });
}

export default async function CollectionPage({ params }: Props) {
  const [collection, categories] = await Promise.all([findCollection((await params).slug), getCategories().catch(() => undefined)]);

  if (!collection) {
    notFound();
  }

  return (
    <ShopFrame categories={categories}>
      <CollectionView collection={collection} />
    </ShopFrame>
  );
}
