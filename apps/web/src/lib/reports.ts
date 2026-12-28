import { apiRequest } from "./api";
import { dayFromNow } from "./format";

/** From the first day to the last, such as "2026-12-28". Both count. */
export type Period = { from: string; to: string };

export type Report = Period & {
  /** What was sold and not given back, without delivery and tax. */
  sales: {
    cents: number;
    orders: number;
    /** Orders that were cancelled or refunded completely. */
    closedOrders: number;
    feeCents: number;
    refundedCents: number;
    by: "day" | "week" | "month";
    parts: (Period & { cents: number })[];
  };
  /** As many days, right before these. */
  before: { days: number; cents: number; orders: number; visits: number };
  /** The stalls that sold most, out of everyone who sold something. */
  stalls: { count: number; best: { id: string; name: string; slug: string; isOpen: boolean; cents: number; orders: number }[] };
  /** What people looked for most without finding anything, and how often that happened in all. */
  searches: { count: number; words: { text: string; count: number; lastDay: string }[] };
  /** How often someone came to the shop, and the sites that sent most of them. The name is empty when their browser didn't say. */
  visits: { count: number; sources: { name: string; count: number }[] };
};

export type ReportFile = "days" | "orders" | "searches" | "stalls";

const usualPeriods = {
  "30-days": () => ({ from: dayFromNow(-29), to: dayFromNow() }),
  "this-month": () => ({ from: firstOf(dayFromNow(), 7), to: dayFromNow() }),
  "last-month": () => {
    const [year, month] = dayFromNow().split("-").map(Number);
    const at = (moment: number) => new Date(moment).toISOString().slice(0, 10);

    return { from: at(Date.UTC(year, month - 2, 1)), to: at(Date.UTC(year, month - 1, 0)) };
  },
  "this-year": () => ({ from: firstOf(dayFromNow(), 4), to: dayFromNow() })
};

export type UsualPeriod = keyof typeof usualPeriods;

export const isUsualPeriod = (name = ""): name is UsualPeriod => Object.hasOwn(usualPeriods, name);

/** What "this month" and the others are today, on the calendar of whoever looks. */
export const daysOf = (name: UsualPeriod): Period => usualPeriods[name]();

export function getReport(accessToken: string, period: Period) {
  return apiRequest<Report>(`/admin/reports?${toQuery(period)}`, { token: accessToken });
}

/** The text of a file with everything, for a spreadsheet. */
export async function getReportFile(accessToken: string, file: ReportFile, period: Period) {
  return (await apiRequest<{ text: string }>(`/admin/reports/files/${file}?${toQuery(period)}`, { token: accessToken })).text;
}

/** Days begin and end where the administrator is. */
function toQuery({ from, to }: Period) {
  return new URLSearchParams({ from, to, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

/** The first day of the same year or month, by keeping that many signs of "2026-12-28". */
const firstOf = (day: string, signs: 4 | 7) => day.slice(0, signs) + "-01-01".slice(signs - 4);
