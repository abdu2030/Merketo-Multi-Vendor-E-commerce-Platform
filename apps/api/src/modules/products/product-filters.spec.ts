import { listChoices } from "./product-filters";

const product = (stall: string, optionNames: string[], ...options: string[][]) => ({
  optionNames,
  store: { name: stall, slug: stall.toLowerCase(), awningColor: null },
  variants: options.map((optionValues) => ({ optionValues }))
});

describe("what a shopper can filter by", () => {
  it("lists stalls, colours and sizes once each, the most common first", () => {
    const choices = listChoices([
      product("Zed", ["Colour", "Size"], ["Blue", "M"], ["Blue", "S"], ["Red", "XL"]),
      product("Ada", ["Size", "Main color"], ["10", "blue"], ["9", "Green"]),
      product("Zed", ["Size"], ["Large"], ["Small"]),
      product("Bea", ["Material"], ["Oak"])
    ]);

    expect(choices).toEqual({
      stalls: ["Zed", "Ada", "Bea"].map((name) => ({ name, slug: name.toLowerCase(), awningColor: null })),
      colours: ["Blue", "Green", "Red"],
      sizes: ["S", "Small", "M", "Large", "XL", "9", "10"]
    });
  });

  it("has nothing to offer when nothing is on sale", () => {
    expect(listChoices([])).toEqual({ stalls: [], colours: [], sizes: [] });
  });
});
