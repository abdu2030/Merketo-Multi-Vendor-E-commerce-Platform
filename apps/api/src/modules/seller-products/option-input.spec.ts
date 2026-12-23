import { BadRequestException } from "@nestjs/common";
import { readOptions } from "./option-input";

describe("readOptions", () => {
  const choice = (...optionValues: string[]) => ({ optionValues, priceCents: 1000, stockQuantity: 1 });

  it("tells options that were left alone from options that were removed", () => {
    expect(readOptions({})).toBeUndefined();
    expect(readOptions({ optionNames: [], variants: [] })).toEqual({ optionNames: [], variants: [], priceCents: undefined });
  });

  it("tidies the words and finds the lowest price", () => {
    expect(readOptions({
      optionNames: [" Colour ", "Size"],
      variants: [{ ...choice(" Blue", "42 "), priceCents: 2500, sku: " " }, { ...choice("Blue", "43"), priceCents: 1900, sku: "B43 " }]
    })).toEqual({
      optionNames: ["Colour", "Size"],
      variants: [
        { optionValues: ["Blue", "42"], priceCents: 2500, stockQuantity: 1, sku: null },
        { optionValues: ["Blue", "43"], priceCents: 1900, stockQuantity: 1, sku: "B43" }
      ],
      priceCents: 1900
    });
  });

  it.each([
    ["names without choices", { optionNames: ["Size"], variants: [] }],
    ["choices without names", { variants: [choice("42")] }],
    ["a blank name", { optionNames: ["Size", " "], variants: [choice("42", "Blue")] }],
    ["a missing value", { optionNames: ["Colour", "Size"], variants: [choice("Blue")] }],
    ["a blank value", { optionNames: ["Size"], variants: [choice(" ")] }],
    ["the same name twice", { optionNames: ["Size", "size"], variants: [choice("42", "43")] }],
    ["the same choice twice", { optionNames: ["Size"], variants: [choice("Large"), choice("large ")] }]
  ])("rejects %s", (_problem, input) => {
    expect(() => readOptions(input)).toThrow(BadRequestException);
  });
});
