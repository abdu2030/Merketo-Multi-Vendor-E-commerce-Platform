"use client";

import { useState } from "react";
import { formatDays, formatMoney } from "@/lib/format";

const MOST_LABELS = 4;

/** From the first day to the last, which can be the same one. */
export type PartOfSales = { from: string; to: string; cents: number };

type Props = {
  currency: string;
  /** What to say instead of the chart when nothing was sold. */
  empty: string;
  note: string;
  /** Days, weeks or months, up to about thirty of them. */
  parts: PartOfSales[];
  title: string;
};

export function SalesChart({ currency, empty, note, parts, title }: Props) {
  const [shown, setShown] = useState<number | null>(null);
  const bars = parts.map(({ cents, from, to }) => ({ cents, from, label: formatDays(from, to, "short") }));
  const steps = axisFor(Math.max(...bars.map(({ cents }) => cents)));
  const labelled = spread(bars.length);
  /** The bars are thinner than their labels, so the last label would stick out. */
  const isNarrow = bars.length > 14;
  const top = steps[steps.length - 1];
  const pointed = shown === null ? null : bars[shown];

  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <h2 className="text-[1.375rem]">{title}</h2>
        <p className="text-sm text-muted">
          {pointed ? (
            <>
              {pointed.label}: <strong className="font-semibold text-ink">{formatMoney(pointed.cents, currency)}</strong>
            </>
          ) : (
            note
          )}
        </p>
      </div>
      {bars.some(({ cents }) => cents) ? (
        <>
          <div aria-hidden="true" className="relative mb-9 ml-12 mt-5 h-[170px] text-sm text-muted" onPointerLeave={() => setShown(null)}>
            {steps.map((step) => (
              <div
                className={`absolute inset-x-0 border-t ${step ? "border-line" : "border-edge"}`}
                key={step}
                style={{ bottom: `${(step / top) * 100}%` }}
              >
                <span className="absolute right-full -translate-y-1/2 pr-2.5">{formatAxis(step, currency)}</span>
              </div>
            ))}
            <div className="absolute inset-0 flex">
              {bars.map(({ cents, from }, index) => (
                <div
                  className={`relative flex flex-1 items-end ${isNarrow ? "px-px sm:px-[3px]" : "px-[2px] sm:px-[7px]"}`}
                  key={from}
                  onPointerEnter={() => setShown(index)}
                >
                  <div className={`w-full rounded-t ${shown === index ? "bg-ink" : "bg-green"}`} style={{ height: `${(cents / top) * 100}%` }} />
                  {labelled.includes(index) ? (
                    <span className={`absolute top-full whitespace-nowrap pt-2 ${isNarrow && index === bars.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2"}`}>{formatDays(from, from, "short")}</span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
          <details className="mt-3 text-sm">
            <summary className="link w-fit cursor-pointer">See the figures</summary>
            <table className="mt-3 w-full max-w-xs">
              <thead className="text-left text-muted">
                <tr>
                  <th className="py-1 font-medium">When</th>
                  <th className="py-1 text-right font-medium">Sales</th>
                </tr>
              </thead>
              <tbody>
                {bars.map(({ cents, from, label }) => (
                  <tr className="border-t border-line" key={from}>
                    <td className="py-1.5">{label}</td>
                    <td className="py-1.5 text-right">{formatMoney(cents, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : (
        <p className="mt-3 text-muted">{empty}</p>
      )}
    </section>
  );
}

/** Which bars get a label: the first, the last and two in between, or all when there are only a few. */
const spread = (count: number) =>
  Array.from({ length: Math.min(count, MOST_LABELS) }, (_, index) => Math.round((index * (count - 1)) / Math.max(Math.min(count, MOST_LABELS) - 1, 1)));

/** Three or four round amounts, from nothing to just above the best day. */
function axisFor(mostCents: number) {
  const rough = Math.max(mostCents, 100) / 3;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((factor) => factor * size).find((candidate) => candidate >= rough) ?? rough;

  return Array.from({ length: Math.ceil(mostCents / step) + 1 }, (_, index) => index * step);
}

function formatAxis(cents: number, currency: string) {
  return new Intl.NumberFormat("en-US", { currency, maximumFractionDigits: cents % 100 ? 2 : 0, notation: "compact", style: "currency" }).format(cents / 100);
}
