import Link from "@/components/ui/link";
import { Price } from "@/components/products/price";
import { SaveButton } from "@/components/saved/save-button";
import { PhotoLabel, PhotoLabels } from "@/components/shop/photo-label";
import { StallName } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { plural } from "@/lib/format";
import type { PublicProduct } from "@/lib/public-products";
import { describeSaving } from "@/lib/sale-prices";

const FEW_LEFT = 3;
const MOST_IN_A_ROW = 4;

type Heading = "h2" | "h3";

export function ProductCard({ heading: Title = "h3", isFirst, product }: { heading?: Heading; isFirst?: boolean; product: PublicProduct }) {
  const { counts, hasSeveralPrices, id, image, oldPriceCents, priceCents, currency, slug, stockQuantity, store, title } = product;
  const saving = describeSaving(product, hasSeveralPrices);

  return (
    <div className="relative min-w-0">
      <Link className="group block" href={`/products/${slug}`}>
        <span className="relative block">
          {/* The name is right below, so a photo only speaks when the stall wrote something else about it. */}
          <Photo alt={image?.altText && image.altText !== title ? image.altText : ""} className="aspect-square" isFirst={isFirst} src={image?.url} />
          <PhotoLabels>
            {store.pause ? (
              <PhotoLabel>On a break</PhotoLabel>
            ) : stockQuantity <= 0 ? (
              <PhotoLabel>Sold out</PhotoLabel>
            ) : (
              <>
                {saving ? <PhotoLabel tone="tomato">{saving}</PhotoLabel> : null}
                {stockQuantity <= FEW_LEFT ? <PhotoLabel tone="marigold">{stockQuantity} left</PhotoLabel> : null}
              </>
            )}
          </PhotoLabels>
        </span>
        <StallName className="mt-3.5 text-sm text-muted" store={store} />
        <Title className="mt-1 font-sans text-base font-medium tracking-normal underline-offset-4 group-hover:underline lg:text-lg">{title}</Title>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
          <Price currency={currency} isFrom={hasSeveralPrices} oldPriceCents={oldPriceCents} priceCents={priceCents} />
          {counts.variants ? <span className="text-sm text-muted">{plural(counts.variants, "option")}</span> : null}
        </p>
      </Link>
      <SaveButton className="absolute right-2.5 top-2.5" product={{ id, title }} />
    </div>
  );
}

/** `isFirst` is for the products that a page starts with. The photos in the first row then don't wait. */
export function ProductGrid({
  className = "lg:grid-cols-4",
  heading,
  isFirst = false,
  products
}: {
  className?: string;
  heading?: Heading;
  isFirst?: boolean;
  products: PublicProduct[];
}) {
  return (
    <ul className={`grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-6 lg:gap-y-10 ${className}`}>
      {products.map((product, index) => (
        <li key={product.id}>
          <ProductCard heading={heading} isFirst={isFirst && index < MOST_IN_A_ROW} product={product} />
        </li>
      ))}
    </ul>
  );
}
