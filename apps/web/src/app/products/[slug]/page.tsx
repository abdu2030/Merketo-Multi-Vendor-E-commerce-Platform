import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ProductPurchaseActions } from "@/components/products/product-purchase-actions";
import { ProductReviewsPanel } from "@/components/reviews/product-reviews-panel";
import { ProductGrid } from "@/components/shop/product-card";
import { ShopFrame } from "@/components/shop/shop-frame";
import { StallName } from "@/components/ui/awning";
import { Card, Star, Truck } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { ApiError } from "@/lib/api";
import { getCategories } from "@/lib/categories";
import { formatMoney, plural } from "@/lib/format";
import { getPublicProduct, getPublicProducts } from "@/lib/public-products";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type ProductPageProps = { params: Promise<{ slug: string }> };

const findProduct = cache(async (slug: string) => {
  try {
    return await getPublicProduct(slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }

    throw error;
  }
});

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const product = await findProduct((await params).slug);

  return { title: product.title, description: product.description.slice(0, 160) };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const product = await findProduct((await params).slug);
  const [categories, sameStall] = await Promise.all([
    getCategories().catch(() => []),
    getPublicProducts({ storeSlug: product.store.slug, limit: 5 }).catch(() => null)
  ]);
  const { category, currency, priceCents, store, title } = product;
  const mainCategoryId = categories.find(({ id }) => id === category.id)?.parentId;
  const mainCategory = categories.find(({ id }) => id === mainCategoryId) ?? category;
  const photos = product.images.length ? product.images : product.image ? [product.image] : [];
  const more = sameStall?.items.filter(({ id }) => id !== product.id).slice(0, 4) ?? [];
  const stallHref = `/products?storeSlug=${store.slug}`;

  return (
    <ShopFrame active={mainCategory.slug} categories={categories}>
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

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] lg:gap-14">
          <div className="-mx-4 flex snap-x snap-mandatory gap-1 overflow-x-auto sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-3.5 sm:overflow-visible">
            {photos.length ? (
              photos.map((photo, index) => (
                <Photo
                  alt={photo.altText ?? title}
                  className={`w-full flex-none snap-center ${index === 0 || (index === photos.length - 1 && photos.length % 2 === 0) ? "aspect-square sm:col-span-2 sm:aspect-[5/4]" : "aspect-square"}`}
                  eager={index === 0}
                  key={photo.id}
                  src={photo.url}
                />
              ))
            ) : (
              <span className="flex aspect-square w-full items-center justify-center bg-linen text-muted sm:col-span-2 sm:aspect-[5/4]">
                The stall hasn’t added a photo yet
              </span>
            )}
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
              <p className="figure text-3xl">{formatMoney(priceCents, currency)}</p>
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

            {product.variants.length ? (
              <div className="mt-6">
                <h2 className="font-sans text-base font-semibold tracking-normal">Comes in</h2>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {product.variants.map((variant) => (
                    <li
                      className={`rounded border px-3.5 py-2.5 text-sm font-medium ${variant.stockQuantity > 0 ? "border-edge" : "border-dashed border-edge text-muted"}`}
                      key={variant.id}
                    >
                      {variant.optionValues.join(", ")}
                      {variant.stockQuantity > 0 ? null : ", sold out"}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <ProductPurchaseActions price={formatMoney(priceCents, currency)} productId={product.id} stockQuantity={product.stockQuantity} />

            <div className="mt-5 grid gap-3 bg-linen px-5 py-[18px]">
              <div className="flex gap-3">
                <Truck size={24} />
                <p>
                  <strong className="font-semibold">Sent by {store.name}</strong>
                  <span className="block text-sm text-muted">The stall packs your parcel. Follow it from your orders.</span>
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
        </div>

        <div className="mt-14 scroll-mt-4 border-t border-line pt-10 lg:mt-[72px]" id="reviews">
          <ProductReviewsPanel productId={product.id} productTitle={title} />
        </div>

        {more.length ? (
          <section>
            <div className="mb-6 mt-14 flex items-end justify-between gap-6 lg:mt-[72px]">
              <h2 className="text-2xl sm:text-4xl">More from {store.name}</h2>
              <Link className="link whitespace-nowrap text-sm sm:text-base" href={stallHref}>
                Visit stall
              </Link>
            </div>
            <ProductGrid products={more} />
          </section>
        ) : null}
      </div>
    </ShopFrame>
  );
}
