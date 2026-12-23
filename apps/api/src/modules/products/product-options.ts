import { Prisma } from "@prisma/client";

export const chosenVariantSelect = {
  id: true,
  optionValues: true,
  priceDeltaCents: true,
  stockQuantity: true,
  image: { select: { id: true, url: true, altText: true, sortOrder: true } }
} as const;

type CartLine = {
  product: { optionNames: string[]; priceCents: number; stockQuantity: number };
  variant: Prisma.ProductVariantGetPayload<{ select: typeof chosenVariantSelect }> | null;
};

/** Gives something in a cart the price, stock and photo of the option its buyer chose. */
export function withChosenVariant<Line extends CartLine>({ product, variant, ...line }: Line) {
  return {
    ...line,
    variantId: variant?.id ?? null,
    optionLabel: variant ? describeOption(product.optionNames, variant.optionValues) : null,
    // The seller has added options since, or removed the one that was chosen.
    needsChoice: !variant && product.optionNames.length > 0,
    product: {
      ...(product as Line["product"]),
      ...(variant?.image ? { images: [variant.image] } : {}),
      priceCents: product.priceCents + (variant?.priceDeltaCents ?? 0),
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
