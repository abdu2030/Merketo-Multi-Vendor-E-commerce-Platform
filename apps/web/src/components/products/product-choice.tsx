"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { formatMoney } from "@/lib/format";
import { findVariants, listValues } from "@/lib/options";
import type { PublicProductDetail } from "@/lib/public-products";

type Product = Pick<PublicProductDetail, "currency" | "hasSeveralPrices" | "id" | "optionNames" | "priceCents" | "stockQuantity" | "variants">;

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
  const { priceCents, stockQuantity } = variant ?? product;

  return {
    chosen,
    isReminded,
    missing,
    price: `${product.hasSeveralPrices && !variant ? "From " : ""}${formatMoney(priceCents, currency)}`,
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
export function ProductChoice({ children, product }: { children: ReactNode; product: Product }) {
  return <ChoiceContext value={useChoice(product)}>{children}</ChoiceContext>;
}

export function useProductChoice() {
  const choice = useContext(ChoiceContext);

  if (!choice) {
    throw new Error("Put this inside ProductChoice.");
  }

  return choice;
}

export function ProductPrice() {
  return (
    <p aria-live="polite" className="figure text-3xl">
      {useProductChoice().price}
    </p>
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
