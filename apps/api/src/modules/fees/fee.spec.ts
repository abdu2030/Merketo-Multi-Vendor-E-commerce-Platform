import { feeOn, feesByCategory, USUAL_FEE } from "./fee";

const categories = [
  { id: "jewellery", parentId: null },
  { id: "rings", parentId: "jewellery" },
  { id: "signets", parentId: "rings" },
  { id: "books", parentId: null }
];

describe("what the marketplace keeps", () => {
  it("rounds to whole cents", () => {
    expect([5040, 1799, 4, 5, 0].map((cents) => feeOn(cents, 1000))).toEqual([504, 180, 0, 1, 0]);
    expect([feeOn(3333, 725), feeOn(5000, 0)]).toEqual([242, 0]);
  });

  it("is 10% until someone says something else", () => {
    expect(USUAL_FEE).toBe(1000);
    expect(feesByCategory([], categories)("books")).toBe(1000);
    expect(feesByCategory([{ categoryId: null, basisPoints: 800 }], categories)("books")).toBe(800);
  });

  it("comes from the nearest category that has its own, and nothing is a fee too", () => {
    const feeOf = feesByCategory([{ categoryId: null, basisPoints: 800 }, { categoryId: "jewellery", basisPoints: 1500 }, { categoryId: "rings", basisPoints: 0 }], categories);

    expect(["jewellery", "rings", "signets", "books", "gone"].map(feeOf)).toEqual([1500, 0, 0, 800, 800]);
  });

  it("doesn't go round for ever when two categories are inside each other", () => {
    expect(feesByCategory([], [{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }])("a")).toBe(USUAL_FEE);
  });
});
