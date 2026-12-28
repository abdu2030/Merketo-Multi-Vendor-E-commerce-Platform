"use client";

import { FormEvent, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { formatDay, formatMoney, messageFrom, toCents } from "@/lib/format";
import { describeSaving, type SaleProduct, type SaleTerms } from "@/lib/sale-prices";

type SaleForm = { price: string; startsOn: string; endsOn: string };

/** `start` is the product whose sale is set or changed. Without it, the seller picks one of the choices first. */
export function SalePriceDialog({
  choices,
  onClose,
  onSave,
  start
}: {
  choices: SaleProduct[];
  onClose: () => void;
  onSave: (product: SaleProduct, terms: SaleTerms) => Promise<void>;
  start?: SaleProduct;
}) {
  const [product, setProduct] = useState(start);
  const [form, setForm] = useState(() => toForm(start));
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const sale = start?.sale;
  const field = (name: keyof SaleForm) => ({
    className: "field",
    name,
    onChange: (event: { target: { value: string } }) => setForm((current) => ({ ...current, [name]: event.target.value })),
    value: form[name]
  });

  function choose(id: string) {
    const next = choices.find((choice) => choice.id === id);
    setProduct(next);
    setForm((current) => ({ ...current, startsOn: next?.wait?.until ?? "" }));
    setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Half a date looks like none at all, and the sale would start right away.
    const hasHalfDate = event.currentTarget.querySelector<HTMLInputElement>('[name="startsOn"]')?.validity.badInput;
    const terms = hasHalfDate ? "Enter a whole first day that exists, or leave it empty." : readForm(form, product);

    if (typeof terms === "string" || !product) {
      setError(typeof terms === "string" ? terms : "");
      return;
    }

    setIsSaving(true);
    setError("");

    try {
      await onSave(product, terms);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t save the sale price. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={sale ? `Change the sale of ${start.title}` : start ? `A sale price for ${start.title}` : "Set a sale price"}>
      <form className="mt-5 grid gap-5 sm:grid-cols-2" noValidate onSubmit={handleSubmit}>
        {start ? null : (
          <Field className="sm:col-span-2" label="Product">
            <select className="field" onChange={(event) => choose(event.target.value)} value={product?.id ?? ""}>
              <option value="">Choose a product</option>
              {choices.map(({ id, title, wait }) => (
                <option key={id} value={id}>
                  {wait ? `${title} (from ${formatDay(wait.until)})` : title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {product?.wait && !sale ? (
          <Notice className="sm:col-span-2" tone="note">
            {product.wait.why} Shoppers see your old price next to the new one, so it has to be what they paid for 30 days before. The sale can start on {formatDay(product.wait.until)}.
          </Notice>
        ) : null}
        <Field className="sm:col-span-2" hint={product ? describePrices(product, form.price) : undefined} label={product && product.highestCents > product.priceCents ? "Sale price of the cheapest choice, in US dollars" : "Sale price in US dollars"}>
          <input {...field("price")} autoComplete="off" inputMode="decimal" placeholder="15.00" />
        </Field>
        {sale?.isOn ? null : (
          <Field hint="Leave it empty to start right away." label="First day (optional)">
            <input {...field("startsOn")} min={product?.wait?.until} type="date" />
          </Field>
        )}
        <Field className={sale?.isOn ? "sm:col-span-2" : ""} hint="A sale can last 30 days at most." label="Last day">
          <input {...field("endsOn")} min={form.startsOn || undefined} type="date" />
        </Field>
        {error ? <Notice className="sm:col-span-2">{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6 sm:col-span-2">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : "Save sale price"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function toForm(product?: SaleProduct): SaleForm {
  const { sale, wait } = product ?? {};

  return { price: sale ? (sale.priceCents / 100).toFixed(2) : "", startsOn: (sale ? sale.startsOn : wait?.until) ?? "", endsOn: sale?.endsOn ?? "" };
}

/** What it costs without a sale, and what the typed price does to it. */
function describePrices({ currency, highestCents, priceCents }: SaleProduct, typed: string) {
  const [price, highest] = [priceCents, highestCents].map((cents) => formatMoney(cents, currency));
  const saleCents = toCents(typed);
  const saving = saleCents !== undefined && saleCents < priceCents ? describeSaving({ oldPriceCents: priceCents, priceCents: saleCents }) : null;

  if (highestCents === priceCents) {
    return `Its usual price is ${price}.${saving ? ` That’s ${saving}.` : ""}`;
  }

  return `Its choices usually cost ${price} to ${highest}. ${
    saving && saleCents !== undefined
      ? `${formatMoney(priceCents - saleCents, currency)} comes off each of them, so they cost ${formatMoney(saleCents, currency)} to ${formatMoney(highestCents - priceCents + saleCents, currency)}.`
      : "The same amount comes off each of them."
  }`;
}

/** What to save, or what is wrong with what was typed. */
function readForm({ endsOn, price, startsOn }: SaleForm, product?: SaleProduct): SaleTerms | string {
  const priceCents = toCents(price);

  if (!product) {
    return "Choose a product.";
  }

  if (!priceCents) {
    return "Enter the sale price, such as 15.00.";
  }

  if (priceCents >= product.priceCents) {
    return `The sale price has to be lower than ${formatMoney(product.priceCents, product.currency)}.`;
  }

  if (!endsOn) {
    return "Choose the last day.";
  }

  return { priceCents, startsOn: startsOn || null, endsOn };
}
