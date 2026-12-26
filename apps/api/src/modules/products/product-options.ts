import { Prisma } from "@prisma/client";
import { priceNow, salesSelect } from "../sale-prices/sale-price";

export const chosenVariantSelect = {
  id: true,
  pricedSince: true,
  optionValues: true,
  priceDeltaCents: true,
  stockQuantity: true,
  image: { select: { id: true, url: true, altText: true, sortOrder: true } }
} as const;

/** What decides the price of something that is about to be bought. */
export const priceSelect = { priceCents: true, sales: salesSelect } as const satisfies Prisma.ProductSelect;

type CartLine = {
  product: { optionNames: string[]; stockQuantity: number } & Prisma.ProductGetPayload<{ select: typeof priceSelect }>;
  variant: Prisma.ProductVariantGetPayload<{ select: typeof chosenVariantSelect }> | null;
};

/** Gives something in a cart the price, stock and photo of the option its buyer chose. The price is what it costs right now, also during a sale. */
export function withChosenVariant<Line extends CartLine>({ product, variant, ...line }: Line) {
  const { oldPriceCents, priceCents } = priceNow(product, variant);

  return {
    ...line,
    variantId: variant?.id ?? null,
    optionLabel: variant ? describeOption(product.optionNames, variant.optionValues) : null,
    // The seller has added options since, or removed the one that was chosen.
    needsChoice: !variant && product.optionNames.length > 0,
    product: {
      ...(product as Line["product"]),
      ...(variant?.image ? { images: [variant.image] } : {}),
      priceCents,
      oldPriceCents,
      stockQuantity: (variant ?? product).stockQuantity
    }
  };
}

/** "Test Shoes (Colour: Blue, Size: 42)" */
export function nameWithOption(title: string, optionLabel?: string | null) {
  return optionLabel ? `${title} (${optionLabel})` : title;
}

/** "Colour: Blue, Size: 42" */
export function describeOption(optionNames: string[], optionValues: string[]) {
  return optionNames.map((name, index) => `${name}: ${optionValues[index]}`).join(", ");
}
