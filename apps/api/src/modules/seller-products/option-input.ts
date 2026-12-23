import { BadRequestException } from "@nestjs/common";
import { ProductVariantInputDto } from "./dto/product-variant-input.dto";

type OptionsInput = { optionNames?: string[]; variants?: ProductVariantInputDto[] };

/** Checks what a seller sent. Undefined means they left the options alone, and no names means there are none. */
export function readOptions({ optionNames: names, variants: sent }: OptionsInput) {
  if (!names && !sent) {
    return undefined;
  }

  const optionNames = (names ?? []).map((name) => name.trim());
  const variants = (sent ?? []).map((variant) => ({
    ...variant,
    optionValues: variant.optionValues.map((value) => value.trim()),
    sku: typeof variant.sku === "undefined" ? undefined : variant.sku.trim() || null
  }));

  if (Boolean(optionNames.length) !== Boolean(variants.length) || optionNames.some((name) => !name)) {
    throw new BadRequestException("Name each option and add its choices.");
  }

  if (variants.some(({ optionValues }) => optionValues.length !== optionNames.length || optionValues.some((value) => !value))) {
    throw new BadRequestException("Every choice needs a value for each option.");
  }

  if (hasRepeats(optionNames.map(toKey)) || hasRepeats(variants.map(({ optionValues }) => optionKey(optionValues)))) {
    throw new BadRequestException("Use each option and each choice only once.");
  }

  // The product's own price is its cheapest choice, so lists and filters can use it.
  const priceCents = variants.length ? Math.min(...variants.map((variant) => variant.priceCents)) : undefined;

  return { optionNames, variants, priceCents };
}

export type SellerOptions = NonNullable<ReturnType<typeof readOptions>>;

/** The same choice keeps its key when a seller only changes capital letters. */
export function optionKey(optionValues: string[]) {
  return JSON.stringify(optionValues.map(toKey));
}

function toKey(text: string) {
  return text.toLowerCase();
}

function hasRepeats(keys: string[]) {
  return new Set(keys).size !== keys.length;
}
