import { addDays } from "../../common/calendar";

type DayOfSales = { day: string; cents: number };
export type PartOfSales = { from: string; to: string; cents: number };

/** For each length, the most days that are still easy to tell apart in a chart. Longer periods go by month. */
const MOST_BY_DAY = 31;
const MOST_BY_WEEK = 210;

const partOf = {
  day: (day: string) => day,
  /** The Monday that its week begins on. */
  week: (day: string) => addDays(day, -((new Date(day).getUTCDay() + 6) % 7)),
  month: (day: string) => day.slice(0, 7)
};

/** Days that follow each other, added up by day, week or month. The first and the last part can be shorter than the others. */
export function toParts(days: DayOfSales[]) {
  const by = days.length <= MOST_BY_DAY ? "day" : days.length <= MOST_BY_WEEK ? "week" : "month";
  const parts = new Map<string, PartOfSales>();

  for (const { cents, day } of days) {
    const key = partOf[by](day);
    const part = parts.get(key);
    parts.set(key, { from: part?.from ?? day, to: day, cents: (part?.cents ?? 0) + cents });
  }

  return { by, parts: [...parts.values()] } as const;
}
