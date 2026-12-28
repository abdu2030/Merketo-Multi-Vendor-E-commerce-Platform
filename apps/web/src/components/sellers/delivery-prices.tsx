"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAuth } from "@/components/auth/auth-provider";
import { useSeller } from "@/components/sellers/seller-shell";
import { Field } from "@/components/ui/field";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { useLeaveWarning } from "@/components/ui/use-leave-warning";
import { formatMoney, messageFrom, plural, toCents } from "@/lib/format";
import { countryCodes, EVERYWHERE_ELSE, partsOfTheWorld, placeName } from "@/lib/places";
import { getSellerDelivery, saveSellerDelivery, type SellerDelivery } from "@/lib/seller-delivery";

const LONGEST_DISPATCH = 30;
const LONGEST_ON_THE_WAY = 90;

/** Everything as typed, until it is saved. */
type RateForm = { place: string; price: string; freeFrom: string; minDays: string; maxDays: string };
type DeliveryForm = { dispatchDays: string; rates: RateForm[] };

export function DeliveryPrices() {
  const { accessToken } = useAuth();
  const { isOpen, refresh } = useSeller();
  const [form, setForm] = useState<DeliveryForm | null>(null);
  /** The form as it was when it was last loaded or saved. */
  const [savedForm, setSavedForm] = useState<DeliveryForm | null>(null);
  /** The place in the list below the prices, until it is added. */
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState("");
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const show = useCallback((delivery: SellerDelivery) => {
    const fresh = toForm(delivery);

    setSavedForm(fresh);
    setForm(fresh);
  }, []);

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      show(await getSellerDelivery(accessToken));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your delivery prices. Please try again."));
    }
  }, [accessToken, show]);

  useEffect(() => {
    void load();
  }, [load]);

  useLeaveWarning(JSON.stringify(form) !== JSON.stringify(savedForm));

  if (!form) {
    return (
      <>
        <PageHead title="Delivery" />
        {error ? (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void load()} type="button">
              Try again
            </button>
          </Notice>
        ) : (
          <Loading>Loading your delivery prices...</Loading>
        )}
      </>
    );
  }

  /** Changes the form, then puts the cursor where someone goes on. */
  const change = (changed: Partial<DeliveryForm>, thenFocus?: string) => {
    flushSync(() => {
      setIsSaved(false);
      setForm({ ...form, ...changed });
    });

    if (thenFocus) {
      formRef.current?.querySelector<HTMLElement>(thenFocus)?.focus();
    }
  };

  const add = () => {
    setError("");
    setChosen("");
    change({ rates: [...form.rates, { place: chosen, price: "", freeFrom: "", minDays: "", maxDays: "" }] }, `#price-${chosen}`);
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaved(false);

    // Someone who chose a place and forgot to press Add still wants it.
    if (chosen) {
      add();
      return;
    }

    const delivery = form && readForm(form);

    if (!accessToken || !delivery) {
      return;
    }

    if (typeof delivery === "string") {
      setError(delivery);
      return;
    }

    setError("");
    setIsSaving(true);

    try {
      show(await saveSellerDelivery(accessToken, delivery));
      setIsSaved(true);
      void refresh();
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t save your delivery prices. Please try again."));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <PageHead title="Delivery">What buyers pay to get an order from your stall, and when it reaches them.</PageHead>
      <form className="mt-8 max-w-3xl" noValidate onSubmit={save} ref={formRef}>
        {/* What someone types while it is being saved would be lost. */}
        <fieldset className="min-w-0" disabled={isSaving}>
          <Field
            className="border-t border-line pt-6"
            hint="Working days, Monday to Friday. Give yourself enough time, because buyers count on the date."
            label="Days you need to pack an order and hand it over"
          >
            <input
              className="field max-w-24"
              inputMode="numeric"
              onChange={(event) => change({ dispatchDays: event.target.value })}
              value={form.dispatchDays}
            />
          </Field>

          <h2 className="mt-9 text-2xl">Prices</h2>
          <p className="mt-2 max-w-xl text-muted">
            Buyers pay once for everything they order from you together. A price for a country counts before the one for its part of the world.
          </p>
          <ul className="mt-5 border-b border-line">
            {form.rates.map((rate, index) => (
              <RateRow
                dispatchDays={form.dispatchDays}
                key={rate.place}
                onChange={(changed) => change({ rates: form.rates.map((other, at) => (at === index ? { ...other, ...changed } : other)) })}
                onRemove={() => change({ rates: form.rates.filter((_, at) => at !== index) }, "#new-place")}
                rate={rate}
              />
            ))}
          </ul>
          <AddPlace chosen={chosen} onAdd={add} onChoose={setChosen} taken={form.rates.map(({ place }) => place)} />
          <p className="mt-5 max-w-xl" role="status">
            {describeReach(form.rates)}
          </p>

          {error ? <Notice className="mt-6">{error}</Notice> : null}
          {isSaved ? (
            <Notice className="mt-6" tone="good">
              Saved.{isOpen ? " Shoppers see your prices right away. Orders already placed don’t change." : null}
            </Notice>
          ) : null}
          <button className="btn mt-6" type="submit">
            {isSaving ? "Saving..." : "Save delivery"}
          </button>
        </fieldset>
      </form>
    </>
  );
}

function RateRow({
  dispatchDays,
  onChange,
  onRemove,
  rate
}: {
  dispatchDays: string;
  onChange: (changed: Partial<RateForm>) => void;
  onRemove: () => void;
  rate: RateForm;
}) {
  const name = placeName(rate.place);
  const input = (field: Exclude<keyof RateForm, "place">, inputMode: "decimal" | "numeric") => ({
    className: "field",
    inputMode,
    onChange: (event: { target: { value: string } }) => onChange({ [field]: event.target.value }),
    value: rate[field]
  });
  const [ready, first, last] = [dispatchDays, rate.minDays, rate.maxDays].map(readDays);
  const isClear = ready !== undefined && first !== undefined && last !== undefined && first <= last;
  const freeFromCents = toCents(rate.freeFrom);

  return (
    <li className="border-t border-line py-5">
      <fieldset>
        <legend className="float-left font-semibold">{name}</legend>
        <button className="link float-right text-sm" onClick={onRemove} type="button">
          Remove<span className="sr-only"> {name}</span>
        </button>
        <div className="clear-both grid grid-cols-2 gap-3 pt-3 sm:grid-cols-[1fr_1fr_1fr_1fr] sm:gap-4">
          <Field label="Price in dollars">
            <input {...input("price", "decimal")} id={`price-${rate.place}`} placeholder="6.00" />
          </Field>
          <Field label="Free from (optional)">
            <input {...input("freeFrom", "decimal")} placeholder="Never" />
          </Field>
          <Field label="Fewest days on the way">
            <input {...input("minDays", "numeric")} placeholder="2" />
          </Field>
          <Field label="Most days on the way">
            <input {...input("maxDays", "numeric")} placeholder="4" />
          </Field>
        </div>
        <p className="mt-2.5 text-sm text-muted">
          {isClear ? `Arrives ${first === last ? "" : `${ready + first} to `}${plural(ready + last, "working day")} after someone orders. ` : null}
          {freeFromCents ? `Free when they spend ${formatMoney(freeFromCents, "USD")} or more with you.` : null}
        </p>
      </fieldset>
    </li>
  );
}

/** Has its own button, because a list that is closed changes with every key someone presses. */
function AddPlace({ chosen, onAdd, onChoose, taken }: { chosen: string; onAdd: () => void; onChoose: (place: string) => void; taken: string[] }) {
  const options = (places: string[]) =>
    places
      .filter((place) => !taken.includes(place))
      .map((place) => (
        <option key={place} value={place}>
          {placeName(place)}
        </option>
      ));

  return (
    <div className="mt-5 flex max-w-md items-end gap-3">
      <Field className="min-w-0 flex-1" label="Add a place">
        <select className="field" id="new-place" onChange={(event) => onChoose(event.target.value)} value={chosen}>
          <option value="">Choose where you deliver</option>
          <optgroup label="Parts of the world">{options(partsOfTheWorld)}</optgroup>
          <optgroup label="Countries">{options(countryCodes)}</optgroup>
        </select>
      </Field>
      <button className="btn btn-outline" disabled={!chosen} onClick={onAdd} type="button">
        Add
      </button>
    </div>
  );
}

function describeReach(rates: RateForm[]) {
  if (!rates.length) {
    return "Without any prices, delivery from your stall is free everywhere, and you pay for every parcel.";
  }

  return rates.some(({ place }) => place === EVERYWHERE_ELSE)
    ? "You deliver to every country."
    : "People in other countries can’t order from you. To let them, add “Everywhere else”.";
}

function toForm({ dispatchDays, rates }: SellerDelivery): DeliveryForm {
  const inDollars = (cents: number) => (cents / 100).toFixed(2);

  return {
    dispatchDays: dispatchDays === null ? "" : String(dispatchDays),
    rates: rates
      .map(({ freeFromCents, maxDays, minDays, place, priceCents }) => ({
        place,
        price: inDollars(priceCents),
        freeFrom: freeFromCents === null ? "" : inDollars(freeFromCents),
        minDays: String(minDays),
        maxDays: String(maxDays)
      }))
      // Countries by name, then the parts of the world, with "everywhere else" at the end.
      .sort((a, b) => rankOf(a.place) - rankOf(b.place) || placeName(a.place).localeCompare(placeName(b.place), "en"))
  };
}

function rankOf(place: string) {
  return place === EVERYWHERE_ELSE ? 2 : partsOfTheWorld.includes(place) ? 1 : 0;
}

/** What to save, or what is wrong with what was typed. */
function readForm(form: DeliveryForm): SellerDelivery | string {
  const dispatchDays = readDays(form.dispatchDays);
  const rates: SellerDelivery["rates"] = [];

  if (!dispatchDays || dispatchDays > LONGEST_DISPATCH) {
    return `Enter how many days you need to pack an order, from 1 to ${LONGEST_DISPATCH}.`;
  }

  for (const { freeFrom, maxDays, minDays, place, price } of form.rates) {
    const name = placeName(place);
    const priceCents = toCents(price);
    const freeFromCents = freeFrom.trim() ? toCents(freeFrom) : null;
    const [first, last] = [readDays(minDays), readDays(maxDays)];

    if (priceCents === undefined) {
      return `Enter a price for ${name}, such as 6.00. Use 0 if delivery there is free.`;
    }

    if (freeFromCents === undefined || freeFromCents === 0) {
      return `Enter the amount that makes delivery free for ${name}, such as 50.00, or leave it empty.`;
    }

    if (first === undefined || last === undefined || last > LONGEST_ON_THE_WAY) {
      return `Enter the days on the way for ${name}, as whole numbers up to ${LONGEST_ON_THE_WAY}.`;
    }

    if (first > last) {
      return `The most days on the way for ${name} can’t be lower than the fewest.`;
    }

    rates.push({ place, priceCents, freeFromCents, minDays: first, maxDays: last });
  }

  return { dispatchDays, rates };
}

function readDays(value: string) {
  return /^\d{1,3}$/.test(value.trim()) ? Number(value) : undefined;
}
