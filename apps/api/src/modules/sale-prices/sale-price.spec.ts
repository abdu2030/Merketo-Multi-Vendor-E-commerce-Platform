import { findFirstStart, findOwnSale, priceNow } from "./sale-price";

const day = (text: string) => new Date(`2027-${text}T00:00:00.000Z`);

describe("priceNow", () => {
  const sale = { priceCents: 1500, startsAt: day("03-01"), endsAt: day("03-08") };
  const mug = { priceCents: 2000, sales: [sale] };
  const large = { pricedSince: day("01-01"), priceDeltaCents: 600 };

  it("is the sale price from the first moment until just before the last", () => {
    const usual = { priceCents: 2000, oldPriceCents: null, saleEndsOn: null };
    const reduced = { priceCents: 1500, oldPriceCents: 2000, saleEndsOn: "2027-03-07" };

    expect(priceNow(mug, null, new Date(sale.startsAt.getTime() - 1))).toEqual(usual);
    expect(priceNow(mug, null, sale.startsAt)).toEqual(reduced);
    expect(priceNow(mug, null, new Date(sale.endsAt.getTime() - 1))).toEqual(reduced);
    expect(priceNow(mug, null, sale.endsAt)).toEqual(usual);
    expect(priceNow({ priceCents: 2000, sales: [] })).toEqual(usual);
  });

  it("takes the same amount off each choice", () => {
    expect(priceNow(mug, large, day("03-02"))).toEqual({ priceCents: 2100, oldPriceCents: 2600, saleEndsOn: "2027-03-07" });
    expect(priceNow(mug, large, day("04-01")).priceCents).toBe(2600);
  });

  it("has no old price for a dearer choice that didn't cost this for 30 days before the sale", () => {
    expect(priceNow(mug, { ...large, pricedSince: day("01-30") }, day("03-02")).oldPriceCents).toBe(2600);
    expect(priceNow(mug, { ...large, pricedSince: day("01-31") }, day("03-02"))).toMatchObject({ priceCents: 2100, oldPriceCents: null });
    // A new colour costs what the others have cost all along.
    expect(priceNow(mug, { pricedSince: day("03-01"), priceDeltaCents: 0 }, day("03-02")).oldPriceCents).toBe(2000);
  });

  it("tells the seller about a sale until it has ended", () => {
    const own = { priceCents: 1500, startsOn: "2027-03-01", endsOn: "2027-03-07" };

    expect(findOwnSale(mug, day("02-01"))).toEqual({ ...own, isOn: false });
    expect(findOwnSale(mug, day("03-07"))).toEqual({ ...own, isOn: true });
    expect(findOwnSale(mug, day("03-08"))).toBeNull();
  });
});

describe("findFirstStart", () => {
  const mug = { inShopSince: day("01-01"), updatedAt: day("02-20"), lastSaleEndedAt: null, priceCents: 2000, priceChanges: [] };
  const from = (fromCents: number, date: string) => ({ fromCents, createdAt: day(date) });
  const why = "We haven’t seen it in the shop at this price for 30 days yet.";

  it("comes 30 days after the last thing that made the old price less than real", () => {
    expect(findFirstStart(mug)).toEqual({ at: day("01-31"), why });
    expect(findFirstStart({ ...mug, priceChanges: [from(1500, "02-01")] })).toEqual({ at: day("03-03"), why });
    expect(findFirstStart({ ...mug, lastSaleEndedAt: day("02-10"), priceChanges: [from(1500, "02-01")] })).toEqual({ at: day("03-12"), why: "Its last sale ended on 10 February." });
    expect(findFirstStart({ ...mug, inShopSince: null }).at).toEqual(day("03-22"));
  });

  it("only minds prices that were lower than the one now", () => {
    // From 20 to 200 dollars by mistake, and back.
    expect(findFirstStart({ ...mug, priceChanges: [from(2000, "02-01"), from(20000, "02-02")] }).at).toEqual(day("01-31"));
  });
});
