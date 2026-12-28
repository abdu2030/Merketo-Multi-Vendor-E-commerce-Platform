"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import { Field } from "@/components/ui/field";
import Link from "@/components/ui/link";
import { Figure, Figures, Notice, PageHead } from "@/components/ui/states";
import { SalesChart } from "@/components/work/sales-chart";
import { formatCount, formatDay, formatDays, formatMoney, messageFrom, plural, problemsFrom } from "@/lib/format";
import { daysOf, getReport, getReportFile, isUsualPeriod, Period, Report, ReportFile, UsualPeriod } from "@/lib/reports";
import { saveFile } from "@/lib/save-file";

const PATH = "/dashboard/admin/reports";
const PROBLEM = "We couldn’t load the report. Please try again.";
const periods: { label: string; name: UsualPeriod }[] = [
  { label: "Last 30 days", name: "30-days" },
  { label: "This month", name: "this-month" },
  { label: "Last month", name: "last-month" },
  { label: "This year", name: "this-year" }
];
const files: { file: ReportFile; label: string; text: string }[] = [
  { file: "orders", label: "Orders", text: "A line for each order: what was paid, given back and kept as our fee. Without names and addresses." },
  { file: "stalls", label: "Stalls", text: "Every stall that had an order, with its sales, delivery and our fee." },
  { file: "days", label: "Sales by day", text: "The visits, orders and sales of each day." },
  { file: "searches", label: "Searches without results", text: "Everything people looked for in vain, and how often." }
];

/** How the marketplace did in some days, which are in the address. Without any, those are the last thirty. */
export function Reports({ from = "", period, to = "" }: { from?: string; period?: string; to?: string }) {
  const own = from || to ? { from, to } : null;
  const chosen = isUsualPeriod(period) ? period : "30-days";
  const days = own ?? daysOf(chosen);

  return (
    <>
      <PageHead title="Reports">Sales are what stalls sold after their own discounts and refunds, without delivery and tax. When money goes back later, it comes off the day of the order.</PageHead>
      <nav aria-label="Which days" className="mt-6 flex flex-wrap gap-2">
        {periods.map(({ label, name }) => (
          <Link aria-current={!own && chosen === name ? "page" : undefined} className="chip" href={`${PATH}?period=${name}`} key={name}>
            {label}
          </Link>
        ))}
        <Link aria-current={own ? "page" : undefined} className="chip" href={addressOf(days)}>
          Other days
        </Link>
      </nav>
      {own ? <OwnDays days={own} /> : null}
      {days.from && days.to ? <ReportOf from={days.from} key={addressOf(days)} to={days.to} /> : null}
    </>
  );
}

function OwnDays({ days }: { days: Period }) {
  const router = useRouter();
  const address = addressOf(days);
  const [form, setForm] = useState(days);
  const [filledFor, setFilledFor] = useState(address);

  // The back button brings other days. The form itself stays, so that the keyboard doesn’t lose its place.
  if (filledFor !== address) {
    setFilledFor(address);
    setForm(days);
  }

  function show(event: FormEvent) {
    event.preventDefault();
    router.push(addressOf(form));
  }

  return (
    <form className="mt-5 flex flex-wrap items-end gap-3" onSubmit={show}>
      <Field label="First day">
        <input className="field" max={form.to || undefined} onChange={(event) => setForm({ ...form, from: event.target.value })} required type="date" value={form.from} />
      </Field>
      <Field label="Last day">
        <input className="field" min={form.from || undefined} onChange={(event) => setForm({ ...form, to: event.target.value })} required type="date" value={form.to} />
      </Field>
      <button className="btn btn-outline" type="submit">
        Show these days
      </button>
    </form>
  );
}

function ReportOf({ from, to }: Period) {
  const { data: report, error, isLoading, reload } = useOwnData(
    useCallback((accessToken: string) => getReport(accessToken, { from, to }).catch((caught) => Promise.reject(new Error(problemsFrom(caught, PROBLEM)))), [from, to]),
    PROBLEM
  );

  return (
    <>
      {/* It stays when the report comes, so that a screen reader says that it is there. */}
      <p className={isLoading && !report ? "py-16 text-muted" : "sr-only"} role="status">
        {report ? `The report of ${nameDays({ from, to })} is here.` : isLoading ? "Adding everything up..." : ""}
      </p>
      {report ? (
        <Results report={report} />
      ) : error && !isLoading ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
    </>
  );
}

function Results({ report }: { report: Report }) {
  const { before, sales, searches, stalls, visits } = report;
  const daysBefore = before.days === 1 ? "the day before" : `in the ${before.days} days before`;

  return (
    <>
      <h2 className="mt-9 text-2xl">{nameDays(report)}</h2>
      <div className="mt-6">
        <Figures>
          <Figure label="Sales" note={`${formatMoney(before.cents, "USD")} ${daysBefore}`} value={formatMoney(sales.cents, "USD")} />
          <Figure label="Orders" note={`${formatCount(before.orders)} ${daysBefore}`} value={formatCount(sales.orders)} />
          <Figure label="An order on average" value={sales.orders ? formatMoney(sales.cents / sales.orders, "USD") : "None"} />
          <Figure label="Our fees" value={formatMoney(sales.feeCents, "USD")} />
          <Figure
            label="Given back to buyers"
            note={sales.closedOrders ? `${plural(sales.closedOrders, "order")} cancelled or refunded` : undefined}
            value={formatMoney(sales.refundedCents, "USD")}
          />
        </Figures>
      </div>
      <div className="mt-11">
        <SalesChart currency="USD" empty="Nothing was sold in these days." note="After the stalls’ discounts and refunds, without delivery and tax" parts={sales.parts} title={`Sales by ${sales.by}`} />
      </div>
      <div className="mt-12 grid gap-x-14 gap-y-10 lg:grid-cols-2">
        <BestStalls stalls={stalls} />
        <EmptySearches searches={searches} />
        <Visits before={`${formatCount(before.visits)} ${daysBefore}`} visits={visits} />
      </div>
      <Files days={report} />
    </>
  );
}

function BestStalls({ stalls: { best, count } }: { stalls: Report["stalls"] }) {
  return (
    <section aria-labelledby="best-stalls">
      <h2 className="text-[1.375rem]" id="best-stalls">
        Best stalls
      </h2>
      {best.length ? (
        <>
          <ol className="mt-3 border-b border-line">
            {best.map(({ cents, id, isOpen, name, orders, slug }, index) => (
              <li className="flex items-baseline gap-4 border-t border-line py-3" key={id}>
                <span aria-hidden="true" className="w-5 flex-none text-right text-sm text-muted">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 break-words">
                  {isOpen ? (
                    <Link className="hover:underline" href={`/stalls/${slug}`}>
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                  <span className="block text-sm text-muted">{plural(orders, "order")}</span>
                </span>
                <span className="font-semibold">{formatMoney(cents, "USD")}</span>
              </li>
            ))}
          </ol>
          {count > best.length ? <p className="mt-3 text-sm text-muted">{`${formatCount(count)} stalls sold something. The file below has all of them.`}</p> : null}
        </>
      ) : (
        <p className="mt-3 text-muted">No stall sold anything in these days.</p>
      )}
    </section>
  );
}

function EmptySearches({ searches: { count, words } }: { searches: Report["searches"] }) {
  return (
    <section aria-labelledby="empty-searches">
      <h2 className="text-[1.375rem]" id="empty-searches">
        Searches without results
      </h2>
      {words.length ? (
        <>
          <p className="mt-1 text-sm text-muted">What shoppers looked for and didn’t find. {count === 1 ? "It happened once." : `It happened ${formatCount(count)} times.`}</p>
          <ul className="mt-3 border-b border-line">
            {words.map(({ count: times, lastDay, text }) => (
              <li className="flex items-baseline justify-between gap-4 border-t border-line py-3" key={text}>
                <span className="min-w-0 break-words">
                  {text}
                  <span className="block text-sm text-muted">Last on {formatDays(lastDay, lastDay)}</span>
                </span>
                <span className="flex-none font-semibold">{times === 1 ? "Once" : `${formatCount(times)} times`}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-3 text-muted">There are none from these days. We keep them for 400 days.</p>
      )}
    </section>
  );
}

/** How often someone came to the shop, and from where. */
function Visits({ before, visits: { count, sources } }: { before: string; visits: Report["visits"] }) {
  return (
    <section aria-labelledby="visits">
      <h2 className="text-[1.375rem]" id="visits">
        Visits
      </h2>
      <p className="figure mt-3 text-3xl">{formatCount(count)}</p>
      <p className="mt-1 text-sm text-muted">{before}</p>
      {count ? (
        <ul className="mt-5 border-b border-line">
          {sources.map(({ count: visits, name }) => (
            <li className="flex items-baseline justify-between gap-4 border-t border-line py-3" key={name}>
              <span className="min-w-0 break-words">
                {name || "Straight to us"}
                {name ? null : <span className="block text-sm text-muted">From an app, a bookmark, or by typing the address</span>}
              </span>
              <span className="flex-none font-semibold">{plural(visits, "visit")}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 text-sm text-muted">We count without cookies, and keep nothing about the visitor. Robots, administrators and browsers that ask not to be followed aren’t in here.</p>
    </section>
  );
}

function Files({ days }: { days: Period }) {
  const { accessToken } = useAuth();
  const [busy, setBusy] = useState<ReportFile | null>(null);
  const [news, setNews] = useState<{ text: string; tone: "good" | "problem" } | null>(null);

  async function download(file: ReportFile, label: string) {
    setBusy(file);
    setNews(null);

    try {
      const name = `${label.toLowerCase().replaceAll(" ", "-")}-${days.from}-to-${days.to}.csv`;
      saveFile(name, await getReportFile(accessToken!, file, days), "text/csv;charset=utf-8");
      setNews({ text: `Saved as ${name}.`, tone: "good" });
    } catch (caught) {
      setNews({ text: messageFrom(caught, "We couldn’t make the file. Please try again."), tone: "problem" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="mt-12 max-w-3xl">
      <h2 className="text-[1.375rem]">Files for a spreadsheet</h2>
      <p className="mt-1 text-sm text-muted">For the same days. They open in Excel, Google Sheets and others.</p>
      <ul className="mt-3 border-b border-line">
        {files.map(({ file, label, text }) => (
          <li className="flex items-center justify-between gap-x-6 border-t border-line py-4" key={file}>
            <div className="min-w-0">
              <h3 className="font-sans text-base font-medium tracking-normal">{label}</h3>
              <p className="text-sm text-muted">{text}</p>
            </div>
            <button className="btn btn-outline btn-small flex-none" disabled={busy !== null} onClick={() => void download(file, label)} type="button">
              {busy === file ? "Making it..." : "Download"}
              <span className="sr-only"> {label}</span>
            </button>
          </li>
        ))}
      </ul>
      {news ? (
        <Notice className="mt-5" tone={news.tone}>
          {news.text}
        </Notice>
      ) : null}
    </section>
  );
}

const nameDays = ({ from, to }: Period) => (from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`);
const addressOf = ({ from, to }: Period) => `${PATH}?${new URLSearchParams({ from, to })}`;
