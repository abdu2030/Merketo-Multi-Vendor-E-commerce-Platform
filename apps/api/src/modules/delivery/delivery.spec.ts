import { addWorkingDays, arrivesWithin, countWorkingDays, DeliveryTerms, quoteDelivery, quoteEachStall, toDay } from "./delivery";
import { findCountry } from "./places";

const thursday = new Date("2026-12-24T21:30:00Z");
const ethiopia = findCountry("ET");

const rate = (place: string, priceCents: number, extra = {}) => ({ place, priceCents, freeFromCents: null, minDays: 2, maxDays: 4, ...extra });
const terms = (...deliveryRates: DeliveryTerms["deliveryRates"]): DeliveryTerms => ({ dispatchDays: 2, deliveryRates });

describe("delivery prices", () => {
  it("charges nothing and promises no day while a stall hasn't set its prices", () => {
    expect(quoteDelivery({ dispatchDays: null, deliveryRates: [] }, ethiopia, 5000, thursday)).toEqual({
      delivers: true, priceCents: 0, freeFromCents: null, sendBy: null, arrivesFrom: null, arrivesTo: null
    });
  });

  it("uses the country's own price first, then its continent's, then the one for everywhere else", () => {
    const everywhere = rate("everywhere-else", 4000);
    const africa = rate("africa", 1500);
    const own = rate("ET", 300);

    expect(quoteDelivery(terms(everywhere, africa, own), ethiopia, 100, thursday).priceCents).toBe(300);
    expect(quoteDelivery(terms(everywhere, africa), ethiopia, 100, thursday).priceCents).toBe(1500);
    expect(quoteDelivery(terms(everywhere), ethiopia, 100, thursday).priceCents).toBe(4000);
    expect(quoteDelivery(terms(everywhere, africa, own), findCountry("France"), 100, thursday).priceCents).toBe(4000);
  });

  it("doesn't deliver to a country without a price, or to one we don't know", () => {
    expect(quoteDelivery(terms(rate("europe", 900)), ethiopia, 100, thursday)).toMatchObject({ delivers: false, priceCents: 0, arrivesTo: null });
    expect(quoteDelivery(terms(rate("everywhere-else", 900)), null, 100, thursday).delivers).toBe(false);
  });

  it("is free from the amount the seller chose, and not a cent below it", () => {
    const stall = terms(rate("ET", 300, { freeFromCents: 5000 }));

    expect(quoteDelivery(stall, ethiopia, 4999, thursday)).toMatchObject({ priceCents: 300, freeFromCents: 5000 });
    expect(quoteDelivery(stall, ethiopia, 5000, thursday)).toMatchObject({ priceCents: 0, freeFromCents: 5000 });
  });

  it("knows which stalls can be there in time, counting every day of the week", () => {
    // Sent on Monday 28 December, there by Friday 1 January at the latest: 8 days from now.
    const stall = terms(rate("ET", 300));

    expect(arrivesWithin(stall, ethiopia, 7, thursday)).toBe(false);
    expect(arrivesWithin(stall, ethiopia, 8, thursday)).toBe(true);
    expect(arrivesWithin(stall, findCountry("France"), 30, thursday)).toBe(false);
    expect(arrivesWithin({ dispatchDays: null, deliveryRates: [] }, ethiopia, 30, thursday)).toBe(false);
  });

  it("counts the working days between two moments", () => {
    const later = (text: string) => countWorkingDays(thursday, new Date(text));

    expect([later("2026-12-24T23:59:00Z"), later("2026-12-25T00:01:00Z"), later("2026-12-27T12:00:00Z"), later("2026-12-28T00:00:00Z")]).toEqual([0, 1, 1, 2]);
  });

  it("counts working days only", () => {
    // Friday and Monday to pack it, then two to four days on the way.
    expect(quoteDelivery(terms(rate("ET", 300)), ethiopia, 100, thursday)).toMatchObject({
      sendBy: "2026-12-28", arrivesFrom: "2026-12-30", arrivesTo: "2027-01-01"
    });
    expect(toDay(addWorkingDays(new Date("2026-12-26T10:00:00Z"), 1))).toBe("2026-12-28");
    expect(toDay(addWorkingDays(new Date("2026-12-26T10:00:00Z"), 0))).toBe("2026-12-26");
  });

  it("charges once for each stall, by what is bought there", () => {
    const clay = { id: "clay", name: "Fern & Clay", ...terms(rate("ET", 850, { freeFromCents: 9000 })) };
    const tempo = { id: "tempo", name: "Tempo Goods", ...terms(rate("africa", 600)) };
    const items = [
      { quantity: 2, product: { priceCents: 3000, store: clay } },
      { quantity: 1, product: { priceCents: 11800, store: tempo } },
      { quantity: 1, product: { priceCents: 3000, store: clay } }
    ];

    expect(quoteEachStall(items, ethiopia, thursday)).toMatchObject([
      { storeId: "clay", storeName: "Fern & Clay", priceCents: 0 },
      { storeId: "tempo", storeName: "Tempo Goods", priceCents: 600 }
    ]);
    expect(quoteEachStall(items.slice(0, 2), ethiopia, thursday)[0].priceCents).toBe(850);
  });
});
