"use client";

import { useState } from "react";
import { formatDays, formatMoney } from "@/lib/format";
import type { DayOfSales } from "@/lib/seller-dashboard";

const LABELLED_DAYS = [0, 4, 8, 13];

/** What the stall sold on each of the last two weeks’ days. */
export function SalesByDay({ currency, sales }: { currency: string; sales: DayOfSales[] }) {
  const [shown, setShown] = useState<number | null>(null);
  const days = sales.map(({ cents, day }) => ({ cents, label: formatDays(day, day, "short") }));
  const steps = axisFor(Math.max(...days.map(({ cents }) => cents)));
  const top = steps[steps.length - 1];
  const pointed = shown === null ? null : days[shown];

  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <h2 className="text-[1.375rem]">Sales by day</h2>
        <p className="text-sm text-muted">
          {pointed ? (
            <>
              {pointed.label}: <strong className="font-semibold text-ink">{formatMoney(pointed.cents, currency)}</strong>
            </>
          ) : (
            "After your discounts and refunds, without delivery and tax"
          )}
        </p>
      </div>
      {days.some(({ cents }) => cents) ? (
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
              {days.map(({ cents, label }, index) => (
                <div
                  className="relative flex flex-1 items-end px-[2px] sm:px-[7px]"
                  key={label}
                  onPointerEnter={() => setShown(index)}
                >
                  <div className={`w-full rounded-t ${shown === index ? "bg-ink" : "bg-green"}`} style={{ height: `${(cents / top) * 100}%` }} />
                  {LABELLED_DAYS.includes(index) ? (
                    <span className="absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap pt-2">{label}</span>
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
                  <th className="py-1 font-medium">Day</th>
                  <th className="py-1 text-right font-medium">Sales</th>
                </tr>
              </thead>
              <tbody>
                {days.map(({ cents, label }) => (
                  <tr className="border-t border-line" key={label}>
                    <td className="py-1.5">{label}</td>
                    <td className="py-1.5 text-right">{formatMoney(cents, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : (
        <p className="mt-3 text-muted">No sales in the last {days.length} days.</p>
      )}
    </section>
  );
}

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
