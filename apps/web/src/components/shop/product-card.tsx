import Link from "@/components/ui/link";
import { SaveButton } from "@/components/saved/save-button";
import { StallName } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { formatMoney, plural } from "@/lib/format";
import type { PublicProduct } from "@/lib/public-products";

const FEW_LEFT = 3;

export function ProductCard({ eager, product }: { eager?: boolean; product: PublicProduct }) {
  const { counts, hasSeveralPrices, id, image, priceCents, currency, slug, stockQuantity, store, title } = product;

  return (
    <div className="relative min-w-0">
      <Link className="group block" href={`/products/${slug}`}>
        <span className="relative block">
          <Photo alt={image?.altText ?? title} className="aspect-square" eager={eager} src={image?.url} />
          {stockQuantity <= FEW_LEFT ? (
            <span
              className={`absolute left-0 top-3.5 px-2.5 py-1 text-sm font-semibold ${stockQuantity > 0 ? "bg-marigold text-ink" : "bg-ink text-paper"}`}
            >
              {stockQuantity > 0 ? `${stockQuantity} left` : "Sold out"}
            </span>
          ) : null}
        </span>
        <StallName className="mt-3.5 text-sm text-muted" store={store} />
        <h3 className="mt-1 font-sans text-base font-medium tracking-normal underline-offset-4 group-hover:underline lg:text-lg">{title}</h3>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
          <span className="font-semibold">{`${hasSeveralPrices ? "From " : ""}${formatMoney(priceCents, currency)}`}</span>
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
