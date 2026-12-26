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

export function ProductCard({ eager, product }: { eager?: boolean; product: PublicProduct }) {
  const { counts, hasSeveralPrices, id, image, oldPriceCents, priceCents, currency, slug, stockQuantity, store, title } = product;
  const saving = describeSaving(product, hasSeveralPrices);

  return (
    <div className="relative min-w-0">
      <Link className="group block" href={`/products/${slug}`}>
        <span className="relative block">
          <Photo alt={image?.altText ?? title} className="aspect-square" eager={eager} src={image?.url} />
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
        <h3 className="mt-1 font-sans text-base font-medium tracking-normal underline-offset-4 group-hover:underline lg:text-lg">{title}</h3>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
          <Price currency={currency} isFrom={hasSeveralPrices} oldPriceCents={oldPriceCents} priceCents={priceCents} />
          {counts.variants ? <span className="text-sm text-muted">{plural(counts.variants, "option")}</span> : null}
        </p>
      </Link>
      <SaveButton className="absolute right-2.5 top-2.5" product={{ id, title }} />
    </div>
  );
}

export function ProductGrid({ className = "lg:grid-cols-4", products }: { className?: string; products: PublicProduct[] }) {
  return (
    <div className={`grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-6 lg:gap-y-10 ${className}`}>
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}
