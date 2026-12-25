import { toCents } from "@/lib/format";
import { listValues } from "@/lib/options";
import type { ProductVariant, VariantInput } from "@/lib/seller-products";

export const MOST_OPTIONS = 2;
export const MOST_CHOICES = 100;
const MOST_IN_STOCK = 1_000_000;
const HIGHEST_PRICE_CENTS = 100_000_000;

export const COUNT_PROBLEM = "Enter a whole number, up to 1,000,000.";
export const PRICE_PROBLEM = "Enter a price in dollars, such as 19.99, up to 1,000,000.";

/** The options as typed. Prices, stock and photos are kept by choice, so they survive changes to the lists. */
export type OptionsForm = {
  options: Array<{ name: string; values: string[] }>;
  /** Empty for the product's usual price. */
  prices: Record<string, string>;
  /** Empty for a combination that the stall doesn't make. */
  stock: Record<string, string>;
  /** The key of a photo for each value of the first option, such as each colour. */
  photos: Record<string, string>;
};

export const noOptions: OptionsForm = { options: [], prices: {}, stock: {}, photos: {} };

type Saved = { optionNames: string[]; priceCents: number; variants: ProductVariant[] };

export function readOptionsForm({ optionNames, priceCents, variants }: Saved): OptionsForm {
  const byChoice = (read: (variant: ProductVariant) => string) => Object.fromEntries(variants.map((variant) => [toKey(variant.optionValues), read(variant)]));

  return {
    options: optionNames.map((name, index) => ({ name, values: listValues(variants, index) })),
    prices: byChoice((variant) => (variant.priceCents === priceCents ? "" : (variant.priceCents / 100).toFixed(2))),
    stock: byChoice(({ stockQuantity }) => String(stockQuantity)),
    photos: Object.fromEntries(variants.map(({ imageId, optionValues }) => [toKey([optionValues[0]]), imageId ?? ""]))
  };
}

/** Changes the lists. New combinations start with none in stock, and what was typed before a second option came goes to its first value. */
export function withOptions(form: OptionsForm, options: OptionsForm["options"]): OptionsForm {
  const next = { ...form, options };
  const stock = { ...form.stock };
  const prices = { ...form.prices };

  for (const values of listChoices(next)) {
    const key = toKey(values);
    const before = toKey(values.slice(0, -1));

    if (!(key in stock)) {
      stock[key] = stock[before] ?? "0";
      prices[key] = prices[before] ?? "";
      // The first value has taken these numbers over.
      delete stock[before];
      delete prices[before];
    }
  }

  return { ...next, prices, stock };
}

/** Adds what someone typed, such as "Blue, Green", without what is there already. */
export function addValues(values: string[], typed: string) {
  const added = typed.split(",").map((value) => value.trim()).filter(Boolean);

  return [...values, ...added].filter((value, index, all) => all.findIndex((other) => other.toLowerCase() === value.toLowerCase()) === index);
}

export function findOptionsProblem(form: OptionsForm) {
  const names = form.options.map(({ name }) => name.trim().toLowerCase());
  const choices = listChoices(form);
  const made = choices.filter((values) => form.stock[toKey(values)]?.trim());

  if (!form.options.length) {
    return "";
  }

  if (names.some((name) => !name) || form.options.some(({ values }) => !values.length)) {
    return "Name each option and add its choices, or remove it.";
  }

  if (new Set(names).size !== names.length) {
    return "Give the two options different names.";
  }

  if (choices.flat().some((value) => value.length > 60)) {
    return "Keep each choice under 60 characters.";
  }

  if (choices.length > MOST_CHOICES) {
    return `That makes ${choices.length} combinations. ${MOST_CHOICES} is the most one product can have.`;
  }

  if (!made.length) {
    return "Fill in how many you have of at least one choice.";
  }

  if (made.some((values) => !isCount(form.stock[toKey(values)]))) {
    return `How many of each choice: ${COUNT_PROBLEM.toLowerCase()}`;
  }

  return made.some((values) => form.prices[toKey(values)]?.trim() && !readPrice(form.prices[toKey(values)])) ? "Enter each choice’s price above zero and up to 1,000,000, or leave it empty." : "";
}

/** What to save. A photo that hasn't been sent yet has no id, so it's left out until it has. */
export function toVariants(form: OptionsForm, usualPriceCents: number, findPhotoId: (key: string) => string | null): VariantInput[] {
  return listChoices(form)
    .filter((values) => form.stock[toKey(values)]?.trim())
    .map((optionValues) => {
      const key = toKey(optionValues);

      return {
        optionValues,
        imageId: findPhotoId(form.photos[toKey([optionValues[0]])] ?? ""),
        priceCents: readPrice(form.prices[key] ?? "") ?? usualPriceCents,
        stockQuantity: Number(form.stock[key])
      };
    });
}

/** Every combination, such as [["Blue", "Small"], ["Blue", "Large"]]. An option without values doesn't count yet. */
export function listChoices({ options }: Pick<OptionsForm, "options">) {
  const filled = options.filter(({ values }) => values.length);

  return filled.length ? filled.reduce<string[][]>((rows, { values }) => rows.flatMap((row) => values.map((value) => [...row, value])), [[]]) : [];
}

export function toKey(values: string[]) {
  return JSON.stringify(values).toLowerCase();
}

export function isCount(typed: string) {
  return /^\d{1,7}$/.test(typed.trim()) && Number(typed) <= MOST_IN_STOCK;
}

/** In cents. Undefined when it isn't a price that the shop can take. */
export function readPrice(typed: string) {
  const cents = toCents(typed);

  return cents !== undefined && cents <= HIGHEST_PRICE_CENTS ? cents : undefined;
}
