export const chosenVariantSelect = { id: true, optionValues: true, priceDeltaCents: true, stockQuantity: true } as const;

type CartLine = {
  product: { optionNames: string[]; priceCents: number; stockQuantity: number };
  variant: { id: string; optionValues: string[]; priceDeltaCents: number; stockQuantity: number } | null;
};

/** Gives something in a cart the price and stock of the option its buyer chose. */
export function withChosenVariant<Line extends CartLine>({ product, variant, ...line }: Line) {
  return {
    ...line,
    variantId: variant?.id ?? null,
    optionLabel: variant ? describeOption(product.optionNames, variant.optionValues) : null,
    // The seller has added options since, or removed the one that was chosen.
    needsChoice: !variant && product.optionNames.length > 0,
    product: {
      ...(product as Line["product"]),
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
function describeOption(optionNames: string[], optionValues: string[]) {
  return optionNames.map((name, index) => `${name}: ${optionValues[index]}`).join(", ");
}
