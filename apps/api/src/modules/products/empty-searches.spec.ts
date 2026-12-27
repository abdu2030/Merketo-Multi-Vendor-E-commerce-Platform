import type { ListProductsQueryDto } from "./dto/list-products-query.dto";
import { isPlainSearch, wordsToKeep } from "./empty-searches";

describe("searches that found nothing", () => {
  it("are kept as typed, apart from capitals and spaces", () => {
    expect([wordsToKeep("  Blue   Mugs "), wordsToKeep("ሻማ"), wordsToKeep("size 42")]).toEqual(["blue mugs", "ሻማ", "size 42"]);
  });

  it("aren't kept when they are about a person, or about nothing", () => {
    expect(["someone@example.invalid", "+251 911 234 567", "0911-23-45-67", "٠٩١١٢٣٤٥٦٧", "someone＠example", "%%", "x".repeat(81)].map(wordsToKeep)).toEqual(Array(7).fill(undefined));
  });

  it("only count without a filter, on the first page of the shop's own search", () => {
    const search = { q: "mug", page: 1, limit: 12, sort: "relevance", deliverTo: "ET", withChoices: true, inStock: false, sale: false } as ListProductsQueryDto;

    expect(isPlainSearch(search)).toBe(true);
    for (const other of [{ q: " " }, { page: 2 }, { withChoices: undefined }, { inStock: true }, { sale: true }, { categorySlug: "cups" }, { stalls: ["kiln"] }, { colours: ["Blue"] }, { maxPriceCents: 5 }, { maxPriceCents: 0 }, { arrivesWithin: 3 }]) {
      expect([other, isPlainSearch({ ...search, ...other } as ListProductsQueryDto)]).toEqual([other, false]);
    }
  });
});
