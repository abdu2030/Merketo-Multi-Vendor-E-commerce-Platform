type Variant = { optionValues: string[] };

/** Every value of one option, such as each colour, once and in the seller's order. */
export function listValues(variants: Variant[], index: number) {
  return [...new Set(variants.map(({ optionValues }) => optionValues[index]))];
}

/** The variants that fit what has been chosen so far. An option that hasn't been chosen yet is empty. */
export function findVariants<Found extends Variant>(variants: Found[], chosen: string[]) {
  return variants.filter(({ optionValues }) => chosen.every((value, index) => !value || value === optionValues[index]));
}
