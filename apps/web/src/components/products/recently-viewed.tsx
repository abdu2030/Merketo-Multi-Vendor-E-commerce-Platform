"use client";

import { useEffect, useState } from "react";
import { ProductRow } from "@/components/shop/product-row";
import { getProductsByIds, type PublicProduct } from "@/lib/public-products";
import { addViewed, forgetViewed, readViewed } from "@/lib/viewed";

const MOST_SHOWN = 4;

/** Shows what someone looked at before this product, and remembers this one for the next page. */
export function RecentlyViewed({ productId }: { productId: string }) {
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [isCleared, setIsCleared] = useState(false);

  useEffect(() => {
    const others = readViewed().filter((id) => id !== productId);
    let isHere = true;

    addViewed(productId);

    if (others.length) {
      getProductsByIds(others).then(
        (found) => isHere && setProducts(found.slice(0, MOST_SHOWN)),
        // The page is complete without it, so there is nothing to tell.
        () => undefined
      );
    }

    return () => {
      isHere = false;
    };
  }, [productId]);

  function clear() {
    forgetViewed();
    setProducts([]);
    setIsCleared(true);
  }

  return (
    <>
      {products.length ? (
        <ProductRow
          action={
            <button className="link whitespace-nowrap text-sm sm:text-base" onClick={clear} type="button">
              Clear<span className="sr-only"> what you viewed</span>
            </button>
          }
          products={products}
          title="Recently viewed"
        />
      ) : null}
      <p className={isCleared ? "mt-14 text-muted lg:mt-[72px]" : "sr-only"} role="status">
        {isCleared ? "Done. We’ve forgotten what you looked at." : null}
      </p>
    </>
  );
}
