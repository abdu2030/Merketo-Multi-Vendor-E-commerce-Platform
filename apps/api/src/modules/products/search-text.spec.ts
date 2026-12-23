import { correctSpelling, listWords, rateMatch, toSearchWords } from "./search-text";

const knownWords = listWords(["Hand-thrown Tumbler", "Tumbler", "Marigold Notebook", "Ink Glaze Vase", "Blue Over-ear Headphones", "Fern & Clay", "Café Mug"]);

describe("searching text", () => {
  it("looks for each word once, without its plural ending", () => {
    expect(toSearchWords(" Blue  VASES, vase & Maker’s glasses ")).toEqual(["blue", "vase", "maker", "glass"]);
    expect(toSearchWords("watches dress gas ሸክላ")).toEqual(["watch", "dress", "gas", "ሸክላ"]);
    expect(toSearchWords("one two three four five six seven")).toHaveLength(6);
    expect(toSearchWords("'; -- %_")).toEqual([]);
  });

  it.each([
    ["tumblr", "tumbler"],
    ["Blue tumbelr", "blue tumbler"],
    ["notbook", "notebook"],
    ["headfones", "headphones"],
    ["hedfones", null],
    ["vaes", "vase"],
    ["cafe", "café"],
    ["frn clay", null],
    ["tumblers", null],
    ["case", null],
    ["bicycle", null]
  ])("reads %s as %s", (typed, meant) => {
    expect(correctSpelling(typed, knownWords)).toBe(meant);
  });

  it("guesses the end of a word only while someone is typing it", () => {
    expect(correctSpelling("notbo", knownWords)).toBeNull();
    expect(correctSpelling("notbo", knownWords, true)).toBe("notebook");
    expect(correctSpelling("notbo mug", knownWords, true)).toBeNull();
  });

  it("puts the title before tags and names, and those before the description", () => {
    const rate = (title: string, tags: string[] = [], store = "Stall") =>
      rateMatch(["ring"], { title, tags, category: { name: "Home" }, store: { name: store } });
    const rates = [rate("Silver Rings"), rate("Ringed Bowl"), rate("Bowl", ["ring"]), rate("Bowl", ["string"])];

    expect(rates).toEqual([10, 8, 4, 1]);
    expect(rate("Bowl", [], "Ring & Co")).toBe(4);
  });
});
