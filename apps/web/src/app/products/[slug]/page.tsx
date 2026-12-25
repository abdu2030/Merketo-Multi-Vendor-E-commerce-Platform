import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { DeliveryFacts } from "@/components/products/delivery-facts";
import { OptionPicker, ProductChoice, ProductPhotos, ProductPrice } from "@/components/products/product-choice";
import { ProductData } from "@/components/products/product-data";
import { ProductPurchaseActions } from "@/components/products/product-purchase-actions";
import { RecentlyViewed } from "@/components/products/recently-viewed";
import { SaveButton } from "@/components/saved/save-button";
import { ProductReviewsPanel } from "@/components/reviews/product-reviews-panel";
import { WhatBuyersSay } from "@/components/reviews/what-buyers-say";
import { ProductRow } from "@/components/shop/product-row";
import { ShopFrame } from "@/components/shop/shop-frame";
import { StallName } from "@/components/ui/awning";
import { Card, SendBack, Star } from "@/components/ui/icons";
import { orNull } from "@/lib/api";
import { RETURN_DAYS, WHO_PAYS_TO_RETURN } from "@/lib/brand";
import { getCategories } from "@/lib/categories";
import { getDeliverTo } from "@/lib/deliver-to-server";
import { formatMoney, plural } from "@/lib/format";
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
  const { category, currency, hasSeveralPrices, id, optionNames, priceCents, stockQuantity, store, title, variants } = product;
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

        <ProductChoice
          className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] lg:gap-14"
          product={{ currency, hasSeveralPrices, id, optionNames, priceCents, stockQuantity, title, variants }}
        >
          <div className="relative">
            <ProductPhotos photos={photos} title={title} />
            <SaveButton className="absolute right-0 top-3.5 sm:right-3.5 lg:hidden" product={{ id, title }} />
          </div>

          <div>
            <div className="flex items-center justify-between gap-4">
              <StallName className="font-medium" store={store} />
              <Link className="link whitespace-nowrap text-sm" href={stallHref}>
                Visit stall
              </Link>
            </div>
            <h1 className="mt-4 break-words text-3xl lg:text-5xl">{title}</h1>
            <div className="mt-3.5 flex flex-wrap items-center gap-x-5 gap-y-1">
              <ProductPrice />
              {product.reviewCount ? (
                <p className="flex items-center gap-1.5">
                  <Star size={16} />
                  <span className="font-semibold">{product.averageRating.toFixed(1)}</span>
                  <a className="ml-1 text-sm underline underline-offset-4" href="#reviews">
                    {plural(product.reviewCount, "review")}
                  </a>
                </p>
              ) : null}
            </div>
            <p className="mt-4 whitespace-pre-line break-words text-lg">{product.description}</p>

            <OptionPicker />
            <ProductPurchaseActions />

            <div className="mt-5 grid gap-3 bg-linen px-5 py-[18px]">
              <DeliveryFacts country={country} currency={currency} delivery={product.delivery} stall={store.name} />
              <div className="flex gap-3">
                <SendBack size={24} />
                <p>
                  <strong className="font-semibold">{RETURN_DAYS} days to return it</strong>
                  <span className="block text-sm text-muted">{WHO_PAYS_TO_RETURN}</span>
                </p>
              </div>
              <div className="flex gap-3">
                <Card size={24} />
                <p>
                  <strong className="font-semibold">Pay once for every stall</strong>
                  <span className="block text-sm text-muted">You pay on Stripe’s secure page. We never see your card number.</span>
                </p>
              </div>
            </div>

            {product.tags.length ? (
              <p className="mt-5 text-sm text-muted">
                See more:{" "}
                {product.tags.map((tag, index) => (
                  <span key={tag}>
                    {index ? ", " : null}
                    <Link className="text-ink underline underline-offset-4" href={`/products?q=${encodeURIComponent(tag)}`}>
                      {tag}
                    </Link>
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        </ProductChoice>

        <div className="mt-14 scroll-mt-4 border-t border-line pt-10 lg:mt-[72px]" id="reviews">
          <WhatBuyersSay
            about={{ productId: id }}
            averageRating={product.averageRating}
            empty="No reviews yet. If you buy this, yours could be the first."
            first={reviews}
            key={id}
            reviewCount={product.reviewCount}
            stall={store.name}
          >
            {reviews?.fit ? (
              <p className="mt-4">
                Fit: <strong className="font-semibold">{fitWords[reviews.fit].toLowerCase()}</strong>
              </p>
            ) : null}
          </WhatBuyersSay>
          <ProductReviewsPanel productId={id} productTitle={title} />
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
