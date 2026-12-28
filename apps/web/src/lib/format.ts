import { ApiError } from "@/lib/api";

export function formatMoney(cents: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

/** Reads an amount someone typed in dollars. Undefined when it isn't one. */
export function toCents(value: string) {
  const amount = Number(value.trim() || NaN);

  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : undefined;
}

export function formatCount(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

/** 22 Dec 2026 */
export function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

/** 1 January 2027, from a day such as "2027-01-01". */
export function formatDay(day: string) {
  // Read in UTC, or people west of London would see the day before.
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC", year: "numeric" }).format(new Date(day));
}

/** 28 to 30 December, from days such as "2026-12-28". */
export function formatDays(from: string, to: string, month: "long" | "short" = "long") {
  // Read in UTC, or people west of London would see the day before.
  const show = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month, timeZone: "UTC" }).format(new Date(day));
  const isSameMonth = from.slice(0, 7) === to.slice(0, 7);

  return from === to ? show(to) : `${isSameMonth ? Number(from.slice(8, 10)) : show(from)} to ${show(to)}`;
}

/** Today on the calendar of whoever looks, such as "2026-12-28", or a day so many days later. */
export function dayFromNow(days = 0) {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);

  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

/** 22 Dec, 14:05 */
export function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
    new Date(value)
  );
}

/** 14:05 */
export function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** What is wrong with each field, for a form that doesn't show it next to the field itself. */
export function problemsFrom(error: unknown, fallback: string) {
  const problems = error instanceof ApiError ? error.fields.flatMap(({ messages }) => messages) : [];

  return problems.join(" ") || messageFrom(error, fallback);
}

/** What the API said went wrong. When the API itself broke, it only says “Internal server error”, so use our words. */
export function messageFrom(error: unknown, fallback: string) {
  const isOurFault = error instanceof ApiError && error.status >= 500;

  return error instanceof Error && !isOurFault ? error.message : fallback;
}
