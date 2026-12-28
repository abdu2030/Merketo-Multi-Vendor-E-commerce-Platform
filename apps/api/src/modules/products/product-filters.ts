import type { StallName } from "../stalls/stall-name";

/** The most to offer of each kind, and so the most that can be ticked. */
export const MOST_CHOICES = 40;
const namedSizes = ["xxs", "xs", "extra small", "s", "small", "m", "medium", "l", "large", "xl", "extra large", "xxl", "2xl", "3xl", "4xl"];

type Listed = { optionNames: string[]; store: StallName; variants: { optionValues: string[] }[] };

const isColour = (optionName: string) => /colou?r/i.test(optionName);
export const isSize = (optionName: string) => /\bsizes?\b/i.test(optionName);

/** What a shopper can narrow these products down by. Sellers name their own options, so only colours and sizes are known. */
export function listChoices(products: Listed[]) {
  const stalls = new Map<string, StallName & { count: number }>();
  const colours = new Map<string, { name: string; count: number }>();
  const sizes = new Map<string, { name: string; count: number }>();

  for (const { optionNames, store, variants } of products) {
    count(stalls, store.slug, store);

    optionNames.forEach((optionName, index) => {
      const group = isColour(optionName) ? colours : isSize(optionName) ? sizes : null;
      // Each product counts once, and "blue" and "Blue" are the same colour.
      const names = new Map(variants.map(({ optionValues }) => [optionValues[index]?.toLowerCase(), optionValues[index]]));

      names.forEach((name, key) => {
        if (group && key) {
          count(group, key, { name });
        }
      });
    });
  }

  return {
    stalls: mostCommon(stalls).map(({ awningColor, name, slug }) => ({ name, slug, awningColor })),
    colours: mostCommon(colours).map(({ name }) => name),
    sizes: mostCommon(sizes).map(({ name }) => name).sort(compareSizes)
  };
}

function count<Item extends object>(group: Map<string, Item & { count: number }>, key: string, item: Item) {
  const known = group.get(key) ?? { ...item, count: 0 };

  known.count += 1;
  group.set(key, known);
}

function mostCommon<Item extends { name: string; count: number }>(group: Map<string, Item>) {
  return [...group.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, MOST_CHOICES);
}

/** S, M, L, then 9, 10, 11, then everything else by name. */
function compareSizes(a: string, b: string) {
  const [first, second] = [a, b].map((size) => namedSizes.indexOf(size.toLowerCase()));

  if (first >= 0 || second >= 0) {
    return (first < 0 ? namedSizes.length : first) - (second < 0 ? namedSizes.length : second);
  }

  return a.localeCompare(b, "en", { numeric: true });
}
