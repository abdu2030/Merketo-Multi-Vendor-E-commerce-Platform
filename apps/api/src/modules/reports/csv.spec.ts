import { toCsv, toDollars } from "./csv";

const cells = (...values: (number | string)[]) => toCsv(["Head"], [values]).split("\r\n")[1];

describe("files for a spreadsheet", () => {
  it("have a line for each row, and say that other alphabets are in them", () => {
    expect(toCsv(["Stall", "Orders"], [["Fern & Clay", 3], ["ሸክላ", 1]])).toBe("\uFEFFStall,Orders\r\nFern & Clay,3\r\nሸክላ,1\r\n");
  });

  it("keep commas, quotes and new lines inside their cell", () => {
    expect(cells("Pots, pans", 'The "best"', "two\nlines")).toBe('"Pots, pans","The ""best""","two\nlines"');
  });

  it("never hold a formula", () => {
    expect(cells("=1+1", "+x", "-x", "@SUM(A1)", " =1", "＝1", "\t=1", '=HYPERLINK("x")')).toBe(`'=1+1,'+x,'-x,'@SUM(A1),' =1,'＝1,"'\t=1","'=HYPERLINK(""x"")"`);
    // Where a semicolon starts a new cell.
    expect(cells("x;=1+1;y", "a, -b", "Pots; pans")).toBe(`"x;'=1+1;y","a,' -b","Pots; pans"`);
    expect(cells("-2.50", "10", "a=1", -3)).toBe("-2.50,10,a=1,-3");
  });

  it("write amounts in dollars", () => {
    expect([0, 5, 123456].map(toDollars)).toEqual(["0.00", "0.05", "1234.56"]);
  });
});
