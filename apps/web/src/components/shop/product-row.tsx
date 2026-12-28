import type { ReactNode } from "react";
import { ProductGrid } from "@/components/shop/product-card";
import type { PublicProduct } from "@/lib/public-products";

/** A few more products below the page itself. */
export function ProductRow({ action, products, title }: { action: ReactNode; products: PublicProduct[]; title: string }) {
  return (
    <section>
      <div className="mb-6 mt-14 flex items-end justify-between gap-6 lg:mt-[72px]">
        <h2 className="min-w-0 break-words text-2xl sm:text-4xl">{title}</h2>
        {action}
      </div>
      <ProductGrid products={products} />
    </section>
  );
}
