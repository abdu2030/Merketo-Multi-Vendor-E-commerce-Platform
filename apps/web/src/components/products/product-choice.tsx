"use client";

import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Price } from "@/components/products/price";
import { Photo } from "@/components/ui/photo";
import { formatDays, formatMoney } from "@/lib/format";
import { findVariants, listValues } from "@/lib/options";
import type { PublicProductDetail, PublicProductImage } from "@/lib/public-products";
import { describeSaving } from "@/lib/sale-prices";

type Product = Pick<PublicProductDetail, "currency" | "hasSeveralPrices" | "id" | "oldPriceCents" | "optionNames" | "priceCents" | "saleEndsOn" | "stockQuantity" | "title" | "variants">;

const ChoiceContext = createContext<ReturnType<typeof useChoice> | null>(null);

function useChoice(product: Product) {
  const { currency, optionNames, variants } = product;
  // An option with a single value leaves nothing to decide.
  const [chosen, setChosen] = useState(() =>
    optionNames.map((_, index) => {
      const values = listValues(variants, index);
      return values.length === 1 ? values[0] : "";
    })
  );
  const [isReminded, setIsReminded] = useState(false);
  const missing = optionNames.filter((_, index) => !chosen[index]);
  const variant = optionNames.length && !missing.length ? findVariants(variants, chosen)[0] : undefined;
  const { oldPriceCents, priceCents, stockQuantity } = variant ?? product;
  const isFrom = product.hasSeveralPrices && !variant;

  return {
    // A colour is enough to show its photo. The size can come later, and may not exist in that colour.
    photoId: (variant ?? variants.find(({ optionValues }) => optionValues[0] === chosen[0]))?.imageId,
    chosen,
    isFrom,
    isReminded,
    missing,
    oldPriceCents,
    price: `${isFrom ? "From " : ""}${formatMoney(priceCents, currency)}`,
    priceCents,
    product,
    // Every option is chosen, but the seller doesn't make that combination.
    stockQuantity: optionNames.length && !missing.length && !variant ? 0 : stockQuantity,
    variant,
    choose: (index: number, value: string) => setChosen((current) => replaceAt(current, index, value)),
    remind: () => setIsReminded(true)
  };
}

function replaceAt(values: string[], index: number, value: string) {
  return values.map((old, at) => (at === index ? value : old));
}

/** Everything inside knows which colour, size or other option the shopper has chosen. */
export function ProductChoice({ children, className, product }: { children: ReactNode; className: string; product: Product }) {
  return (
    <ChoiceContext value={useChoice(product)}>
      <div className={className}>{children}</div>
    </ChoiceContext>
  );
}

export function useProductChoice() {
  const choice = useContext(ChoiceContext);

  if (!choice) {
    throw new Error("Put this inside ProductChoice.");
  }

  return choice;
}

/** The photo of the chosen colour or other option comes first. */
export function ProductPhotos({ photos, title }: { photos: PublicProductImage[]; title: string }) {
  const { photoId } = useProductChoice();
  const strip = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const ordered = [...photos].sort((a, b) => Number(b.id === photoId) - Number(a.id === photoId));

  useEffect(() => {
    strip.current?.scrollTo({ left: 0 });
  }, [photoId]);

  useEffect(() => {
    // On a wide screen the photos are below each other, and there is nothing to scroll.
    const watcher = new ResizeObserver(([{ target }]) => setScrolls(target.scrollWidth > target.clientWidth));

    if (strip.current) {
      watcher.observe(strip.current);
    }

    return () => watcher.disconnect();
  }, []);

  return (
    <div
      aria-label={scrolls ? "Photos" : undefined}
      className="-mx-4 flex snap-x snap-mandatory gap-1 overflow-x-auto sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-3.5 sm:overflow-visible"
      ref={strip}
      role={scrolls ? "group" : undefined}
      tabIndex={scrolls ? 0 : undefined}
    >
      {ordered.length ? (
        ordered.map((photo, index) => (
          <Photo
            alt={photo.altText ?? title}
            className={`w-full flex-none snap-center ${index === 0 || (index === ordered.length - 1 && ordered.length % 2 === 0) ? "aspect-square sm:col-span-2 sm:aspect-[5/4]" : "aspect-square"}`}
            isFirst={index === 0}
            key={photo.id}
            sizes="(min-width: 1024px) 50vw, 100vw"
            src={photo.url}
          />
        ))
      ) : (
        <span className="flex aspect-square w-full items-center justify-center bg-linen text-muted sm:col-span-2 sm:aspect-[5/4]">
          The stall hasn’t added a photo yet
        </span>
      )}
    </div>
  );
}

export function ProductPrice() {
  const { isFrom, oldPriceCents, priceCents, product } = useProductChoice();
  const saving = describeSaving({ oldPriceCents, priceCents }, isFrom);

  return (
    <div aria-live="polite">
      <p className="flex flex-wrap items-baseline gap-x-2.5">
        <Price className="figure text-3xl" currency={product.currency} isFrom={isFrom} oldPriceCents={oldPriceCents} priceCents={priceCents} />
      </p>
      {product.saleEndsOn ? (
        <p className="mt-0.5 font-semibold text-tomato">
          {saving ?? "Sale price"}, until {formatDays(product.saleEndsOn, product.saleEndsOn)}
        </p>
      ) : null}
    </div>
  );
}

export function OptionPicker() {
  const { choose, chosen, isReminded, product } = useProductChoice();
  const { optionNames, variants } = product;

  return optionNames.map((name, index) => (
    <fieldset className="mt-6" key={name}>
      <legend className="font-semibold">
        {name}
        {chosen[index] ? (
          <span className="font-normal text-muted">: {chosen[index]}</span>
        ) : isReminded ? (
          <span className="text-tomato">: choose one</span>
        ) : null}
      </legend>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {listValues(variants, index).map((value) => {
          const isLeft = findVariants(variants, replaceAt(chosen, index, value)).some(({ stockQuantity }) => stockQuantity > 0);

          return (
            <label className={`chip chip-choice ${isLeft ? "" : "border-dashed text-muted line-through"}`} key={value}>
              <input
                checked={chosen[index] === value}
                className="sr-only"
                name={`option-${index}`}
                onChange={() => choose(index, value)}
                type="radio"
                value={value}
              />
              {value}
              {isLeft ? null : <span className="sr-only"> (sold out)</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  ));
}
