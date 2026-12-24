"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAuth } from "@/components/auth/auth-provider";
import { Field } from "@/components/ui/field";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { useLeaveWarning } from "@/components/ui/use-leave-warning";
import { ApiError } from "@/lib/api";
import { formatMoney, messageFrom } from "@/lib/format";
import { countryCodes, placeName } from "@/lib/places";
import { getTaxRates, saveTaxRates, type TaxRate } from "@/lib/tax";

const HIGHEST_BASIS_POINTS = 5000;

/** Everything as typed, until it is saved. */
type RateForm = { country: string; percentage: string; onDelivery: boolean };

export function TaxRates() {
  const { accessToken } = useAuth();
  const [saved, setSaved] = useState<TaxRate[] | null>(null);
  const [rates, setRates] = useState<RateForm[]>([]);
  /** The country in the list below, until it is added. */
  const [chosen, setChosen] = useState("");
  const [isChecked, setIsChecked] = useState(false);
  const [error, setError] = useState("");
  const [isOutdated, setIsOutdated] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const show = useCallback((fresh: TaxRate[]) => {
    setSaved(fresh);
    setRates(toForm(fresh));
    setChosen("");
    setIsChecked(false);
    setIsOutdated(false);
  }, []);

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      show((await getTaxRates(accessToken)).rates);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the taxes. Please try again."));
    }
  }, [accessToken, show]);

  useEffect(() => {
    void load();
  }, [load]);

  useLeaveWarning(Boolean(saved && JSON.stringify(rates) !== JSON.stringify(toForm(saved))));

  if (!saved) {
    return (
      <>
        <PageHead title="Tax" />
        {error ? (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void load()} type="button">
              Try again
            </button>
          </Notice>
        ) : (
          <Loading>Loading the taxes...</Loading>
        )}
      </>
    );
  }

  /** Changes the list, then puts the cursor where someone goes on. */
  const change = (changed: RateForm[], thenFocus?: string) => {
    flushSync(() => {
      setIsDone(false);
      setRates(changed);
    });

    if (thenFocus) {
      formRef.current?.querySelector<HTMLElement>(thenFocus)?.focus();
    }
  };

  const add = () => {
    setIsChecked(false);
    setChosen("");
    change([...rates, { country: chosen, percentage: "", onDelivery: false }], `#tax-${chosen}`);
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsDone(false);
    setError("");

    // Someone who chose a country and forgot to press Add still wants it.
    if (chosen) {
      add();
      return;
    }

    const taxes = rates.map(({ country, onDelivery, percentage }) => ({ country, basisPoints: readPercentage(percentage) ?? 0, onDelivery }));

    flushSync(() => setIsChecked(true));

    if (!accessToken || !saved || taxes.some(({ basisPoints }) => !basisPoints)) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    setIsSaving(true);

    try {
      show((await saveTaxRates(accessToken, saved, taxes)).rates);
      setIsDone(true);
    } catch (caught) {
      setIsOutdated(caught instanceof ApiError && caught.status === 409);
      setError(messageFrom(caught, "We couldn’t save the taxes. Please try again."));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <PageHead title="Tax">What we add to an order for the country it goes to. Shoppers see it as its own line before they pay.</PageHead>
      <form className="mt-8 max-w-3xl" noValidate onSubmit={save} ref={formRef}>
        {/* What someone types while it is being saved would be lost. */}
        <fieldset className="min-w-0" disabled={isSaving}>
          {rates.length ? (
            <ul className="border-b border-line">
              {rates.map((rate, index) => (
                <RateRow
                  isChecked={isChecked}
                  key={rate.country}
                  onChange={(changed) => change(rates.map((other, at) => (at === index ? { ...other, ...changed } : other)))}
                  onRemove={() => change(rates.filter((_, at) => at !== index), "#tax-country")}
                  rate={rate}
                />
              ))}
            </ul>
          ) : null}
          <div className="mt-5 flex max-w-md items-end gap-3">
            <Field className="min-w-0 flex-1" label="Add a country">
              <select className="field" id="tax-country" onChange={(event) => setChosen(event.target.value)} value={chosen}>
                <option value="">Choose where you charge tax</option>
                {countryCodes
                  .filter((code) => !rates.some(({ country }) => country === code))
                  .map((code) => (
                    <option key={code} value={code}>
                      {placeName(code)}
                    </option>
                  ))}
              </select>
            </Field>
            <button className="btn btn-outline" disabled={!chosen} onClick={add} type="button">
              Add
            </button>
          </div>
          <p className="mt-5 max-w-xl" role="status">
            {rates.length ? "Orders to other countries have no tax." : "Without any countries here, nobody pays tax."}
          </p>
          <p className="mt-2 max-w-xl text-muted">Ask an accountant which countries you have to charge tax for, and how much.</p>

          {error ? (
            <Notice className="mt-6">
              {error}{" "}
              {isOutdated ? (
                <button className="link" onClick={() => void load()} type="button">
                  Load them again
                </button>
              ) : null}
            </Notice>
          ) : null}
          {isDone ? (
            <Notice className="mt-6" tone="good">
              Saved. Shoppers see it right away. Orders already placed don’t change.
            </Notice>
          ) : null}
          <button className="btn mt-6" type="submit">
            {isSaving ? "Saving..." : "Save tax"}
          </button>
        </fieldset>
      </form>
    </>
  );
}

function RateRow({
  isChecked,
  onChange,
  onRemove,
  rate
}: {
  isChecked: boolean;
  onChange: (changed: Partial<RateForm>) => void;
  onRemove: () => void;
  rate: RateForm;
}) {
  const name = placeName(rate.country);
  const id = `tax-${rate.country}`;
  const basisPoints = readPercentage(rate.percentage);
  const isWrong = isChecked && !basisPoints;

  return (
    <li className="border-t border-line py-5">
      <fieldset>
        <legend className="float-left font-semibold">{name}</legend>
        <button className="link float-right text-sm" onClick={onRemove} type="button">
          Remove<span className="sr-only"> {name}</span>
        </button>
        <div className="clear-both flex flex-wrap items-end gap-x-8 gap-y-3 pt-3">
          <Field className="w-32" label="Percentage">
            <input
              aria-describedby={`${id}-help`}
              aria-invalid={isWrong}
              className="field"
              id={id}
              inputMode="decimal"
              onChange={(event) => onChange({ percentage: event.target.value })}
              placeholder="15"
              value={rate.percentage}
            />
          </Field>
          <label className="flex min-h-11 items-center gap-3">
            <input checked={rate.onDelivery} className="tick" onChange={(event) => onChange({ onDelivery: event.target.checked })} type="checkbox" />
            Delivery is taxed too
          </label>
        </div>
        <p className={`mt-2.5 text-sm ${isWrong ? "text-tomato" : "text-muted"}`} id={`${id}-help`}>
          {basisPoints
            ? `Someone who buys for $100.00 and pays $10.00 for delivery pays ${formatMoney(Math.round((basisPoints * (rate.onDelivery ? 110 : 100)) / 100), "USD")} in tax.`
            : "Enter a percentage up to 50, with at most two decimals, such as 15 or 7.25."}
        </p>
      </fieldset>
    </li>
  );
}

function toForm(rates: TaxRate[]): RateForm[] {
  return rates
    .map(({ basisPoints, country, onDelivery }) => ({ country, percentage: String(basisPoints / 100), onDelivery }))
    .sort((a, b) => placeName(a.country).localeCompare(placeName(b.country), "en"));
}

/** "15", "7.25", "7,25" and "15%" all work. The answer is in hundredths of a percent, or undefined when we can't use it. */
function readPercentage(typed: string) {
  const [, number] = /^(\d{1,3}(?:[.,]\d{1,2})?)\s*%?$/.exec(typed.trim()) ?? [];
  const basisPoints = number ? Math.round(Number(number.replace(",", ".")) * 100) : 0;

  return basisPoints > 0 && basisPoints <= HIGHEST_BASIS_POINTS ? basisPoints : undefined;
}
