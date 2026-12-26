import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ProductData } from "@/components/products/product-data";
import { ProductSheet } from "@/components/products/product-sheet";
import { RecentlyViewed } from "@/components/products/recently-viewed";
import { WhatBuyersSay } from "@/components/reviews/what-buyers-say";
import { ProductRow } from "@/components/shop/product-row";
import { ShopFrame } from "@/components/shop/shop-frame";
import { orNull } from "@/lib/api";
import { getCategories } from "@/lib/categories";
import { getDeliverTo } from "@/lib/deliver-to-server";
import { formatMoney } from "@/lib/format";
import { getPublicProduct, getPublicProducts, type PublicProduct } from "@/lib/public-products";
import { fitWords, getProductReviews } from "@/lib/reviews";
import { describePage } from "@/lib/site";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const MORE_FROM_STALL = 4;

type ProductPageProps = { params: Promise<{ slug: string }> };

const findProduct = cache(async (slug: string) => (await orNull(getPublicProduct(slug, await getDeliverTo()))) ?? notFound());

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { currency, description, hasSeveralPrices, image, priceCents, slug, store, title } = await findProduct((await params).slug);
  const price = `${hasSeveralPrices ? "From " : ""}${formatMoney(priceCents, currency)}`;

  return describePage({ title, description: `${price} at ${store.name}. ${description}`, path: `/products/${slug}`, photo: image?.url });
}

export default async function ProductPage({ params }: ProductPageProps) {
  const product = await findProduct((await params).slug);
  const [country, categories, reviews, sameStall] = await Promise.all([
    getDeliverTo(),
    getCategories().catch(() => []),
    getProductReviews(product.id).catch(() => null),
    getPublicProducts({ storeSlug: product.store.slug, inStock: true, limit: 24 }).catch(() => null)
  ]);
  const { averageRating, category, delivery, id, reviewCount, store, title } = product;
  const mainCategoryId = categories.find(({ id }) => id === category.id)?.parentId;
  const mainCategory = categories.find(({ id }) => id === mainCategoryId) ?? category;
  const photos = product.images.length ? product.images : product.image ? [product.image] : [];
  const isSameKind = (other: PublicProduct) => Number(other.category.id === category.id);
  // The same kind of thing first, and the latest first within that.
  const more = (sameStall?.items ?? [])
    .filter((other) => other.id !== id)
    .sort((a, b) => isSameKind(b) - isSameKind(a))
    .slice(0, MORE_FROM_STALL);
  const stallHref = `/stalls/${store.slug}`;

  return (
    <ShopFrame active={mainCategory.slug} categories={categories}>
      <ProductData product={product} />
      <div className="page pb-24 lg:pb-0">
        <nav aria-label="Breadcrumb" className="py-4 text-sm text-muted lg:py-[22px]">
          <Link className="py-1 hover:underline" href="/">
            Shop
          </Link>
          {" / "}
          <Link className="py-1 hover:underline" href={`/products?categorySlug=${mainCategory.slug}`}>
            {mainCategory.name}
          </Link>
          {mainCategory.id !== category.id ? (
            <>
              {" / "}
              <Link className="py-1 hover:underline" href={`/products?categorySlug=${category.slug}`}>
                {category.name}
              </Link>
            </>
          ) : null}
          {" / "}
          <span>{title}</span>
        </nav>

        <ProductSheet live={{ averageRating, country, delivery, pause: store.pause, reviewCount, slug: product.slug }} product={{ ...product, images: photos }} store={store} />

        <div className="mt-14 scroll-mt-4 border-t border-line pt-10 lg:mt-[72px]" id="reviews">
          <WhatBuyersSay
            about={{ productId: id }}
            averageRating={averageRating}
            empty="No reviews yet. If you buy this, yours could be the first."
            first={reviews}
            key={id}
            reviewCount={reviewCount}
            stall={store.name}
          >
            {reviews?.fit ? (
              <p className="mt-4">
                Fit: <strong className="font-semibold">{fitWords[reviews.fit].toLowerCase()}</strong>
              </p>
            ) : null}
          </WhatBuyersSay>
        </div>

        {more.length ? (
          <ProductRow
            action={
              <Link className="link whitespace-nowrap text-sm sm:text-base" href={stallHref}>
                Visit stall
              </Link>
            }
            products={more}
            title={`More from ${store.name}`}
          />
        ) : null}
        <RecentlyViewed key={id} productId={id} />
      </div>
    </ShopFrame>
  );
}
