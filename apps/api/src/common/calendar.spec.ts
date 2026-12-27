import { addDays, calendarIn, knownTimeZone, listDays, startOfDay } from "./calendar";

const begins = (day: string, timeZone: string) => startOfDay(day, calendarIn(timeZone)).toISOString();

describe("days on a calendar", () => {
  it("begin at another moment in every place", () => {
    expect(begins("2026-12-28", "UTC")).toBe("2026-12-28T00:00:00.000Z");
    expect(begins("2026-12-28", "Africa/Addis_Ababa")).toBe("2026-12-27T21:00:00.000Z");
    expect(begins("2026-12-28", "Asia/Kathmandu")).toBe("2026-12-27T18:15:00.000Z");
    expect(begins("2026-12-28", "Pacific/Kiritimati")).toBe("2026-12-27T10:00:00.000Z");
    expect(begins("2026-12-28", "Pacific/Pago_Pago")).toBe("2026-12-28T11:00:00.000Z");
    expect([begins("2026-12-28", "+23:59"), begins("2026-12-28", "-23:59")]).toEqual(["2026-12-27T00:01:00.000Z", "2026-12-28T23:59:00.000Z"]);
  });

  it("begin at the right moment when the clocks change", () => {
    expect([begins("2026-03-08", "America/New_York"), begins("2026-03-09", "America/New_York")]).toEqual(["2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"]);
  });

  it("follow each other over the end of a month", () => {
    expect([addDays("2026-12-31", 1), addDays("2028-03-01", -1)]).toEqual(["2027-01-01", "2028-02-29"]);
    expect(listDays("2026-12-30", "2027-01-01")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(listDays("2026-12-30", "2026-12-30")).toEqual(["2026-12-30"]);
  });

  it("are those of London when we don't know the time zone", () => {
    expect([knownTimeZone("Africa/Addis_Ababa"), knownTimeZone("Mars/Olympus"), knownTimeZone()]).toEqual(["Africa/Addis_Ababa", "UTC", "UTC"]);
  });
});
