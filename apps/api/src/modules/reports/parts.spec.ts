import { listDays } from "../../common/calendar";
import { toParts } from "./parts";

const partsOf = (from: string, to: string) => toParts(listDays(from, to).map((day) => ({ day, cents: 1 })));

describe("the parts of a report", () => {
  it("are days for a month at most", () => {
    const { by, parts } = partsOf("2026-12-01", "2026-12-31");

    expect([by, parts.length, parts[30]]).toEqual(["day", 31, { from: "2026-12-31", to: "2026-12-31", cents: 1 }]);
  });

  it("are weeks that begin on Monday for some months, also when the period begins in the middle of one", () => {
    // 1 December 2026 is a Tuesday, and 1 January 2027 a Friday.
    expect(partsOf("2026-12-01", "2027-01-01")).toEqual({
      by: "week",
      parts: [
        { from: "2026-12-01", to: "2026-12-06", cents: 6 },
        { from: "2026-12-07", to: "2026-12-13", cents: 7 },
        { from: "2026-12-14", to: "2026-12-20", cents: 7 },
        { from: "2026-12-21", to: "2026-12-27", cents: 7 },
        { from: "2026-12-28", to: "2027-01-01", cents: 5 }
      ]
    });
  });

  it("are months for longer, and the same month of two years stays apart", () => {
    const { by, parts } = partsOf("2025-12-31", "2026-12-30");

    expect([by, parts.length]).toEqual(["month", 13]);
    expect([parts[0], parts[1], parts[12]]).toEqual([
      { from: "2025-12-31", to: "2025-12-31", cents: 1 },
      { from: "2026-01-01", to: "2026-01-31", cents: 31 },
      { from: "2026-12-01", to: "2026-12-30", cents: 30 }
    ]);
  });

  it("are never more than fit in a chart, and always add up to the whole", () => {
    for (let days = 1; days <= 366; days += 1) {
      const { parts } = toParts(listDays("2026-01-04", "2027-01-04").slice(0, days).map((day) => ({ day, cents: 1 })));

      expect(parts.length).toBeLessThanOrEqual(31);
      expect(parts.reduce((total, { cents }) => total + cents, 0)).toBe(days);
    }
  });
});
