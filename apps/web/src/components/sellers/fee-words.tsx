import type { Fees } from "@/lib/fees";

const list = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** What a seller pays us for a sale, in a sentence or two. */
export function FeeWords({ fees: { basisPoints, categories } }: { fees: Fees }) {
  const others = [...new Set(categories.map((one) => one.basisPoints))].sort((a, b) => b - a);
  const namesOf = (fee: number) => list.format(categories.filter((one) => one.basisPoints === fee).map(({ inside, name }) => (inside ? `${name} (in ${inside})` : name)));

  return (
    <>
      We keep {basisPoints / 100}% of the price when something sells, and nothing of what buyers pay for delivery.
      {others.length ? ` It’s ${list.format(others.map((fee) => `${fee / 100}% for ${namesOf(fee)}`))}.` : ""}
    </>
  );
}
