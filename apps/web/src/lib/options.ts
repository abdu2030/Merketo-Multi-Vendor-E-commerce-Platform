type Variant = { optionValues: string[] };

/** Every value of one option, such as each colour, once and in the seller's order. */
export function listValues(variants: Variant[], index: number) {
  return [...new Set(variants.map(({ optionValues }) => optionValues[index]))];
}
