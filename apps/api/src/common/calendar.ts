import { isTimeZone } from "class-validator";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** A new browser can know a time zone that this server has never heard of. That is no reason to show nothing. */
export const knownTimeZone = (timeZone = "") => (isTimeZone(timeZone) ? timeZone : "UTC");

/** Tells which day a moment is on in this time zone, such as "2026-12-28". Making a calendar is slow, so use one for many moments. */
export function calendarIn(timeZone: string) {
  const calendar = new Intl.DateTimeFormat("en-GB", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" });

  return (moment: Date) => {
    const parts = calendar.formatToParts(moment);

    return ["year", "month", "day"].map((name) => parts.find(({ type }) => type === name)!.value).join("-");
  };
}

/** A number of days after this one, or before it. */
export const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** Every day from the first to the last. */
export const listDays = (from: string, to: string) =>
  Array.from({ length: (Date.parse(to) - Date.parse(from)) / DAY_MS + 1 }, (_, index) => addDays(from, index));

/** The moment that a day begins on this calendar. Clocks change in many places, so it looks for the first minute that has the new date. */
export function startOfDay(day: string, dayOf: (moment: Date) => string) {
  // No time zone is further than this from the time in London.
  let [before, after] = [Date.parse(day) - DAY_MS, Date.parse(day) + DAY_MS];

  while (after - before > MINUTE_MS) {
    const middle = before + Math.round((after - before) / 2 / MINUTE_MS) * MINUTE_MS;

    if (dayOf(new Date(middle)) < day) {
      before = middle;
    } else {
      after = middle;
    }
  }

  return new Date(after);
}
