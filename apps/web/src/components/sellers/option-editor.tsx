"use client";

import { Field } from "@/components/ui/field";
import { listValues } from "@/lib/options";
import type { SellerProduct, SellerProductInput } from "@/lib/seller-products";

const MOST_OPTIONS = 2;
const MOST_CHOICES = 100;

/** The options as typed. Prices and stock are kept by choice, so they survive changes to the lists. */
export type OptionsForm = {
  options: Array<{ name: string; values: string }>;
  prices: Record<string, string>;
  stock: Record<string, string>;
};

export const noOptions: OptionsForm = { options: [], prices: {}, stock: {} };

export function OptionEditor({ form, onChange, usualPrice }: { form: OptionsForm; onChange: (form: OptionsForm) => void; usualPrice: string }) {
  const { options, prices, stock } = form;
  const choices = listChoices(form);
  const setOption = (index: number, change: Partial<OptionsForm["options"][number]>) =>
    onChange({ ...form, options: options.map((option, at) => (at === index ? { ...option, ...change } : option)) });

  return (
    <fieldset className="border-t border-line pt-5">
      <legend className="float-left w-full font-semibold">Sizes, colours and other options</legend>
      <p className="clear-both pt-1 text-sm text-muted">
        {options.length ? "Separate the choices with commas. Shoppers see them in this order." : "Does it come in more than one size, colour or style?"}
      </p>
      {options.map((option, index) => (
        <div className="mt-4 grid items-end gap-x-4 gap-y-3 sm:grid-cols-[180px_minmax(0,1fr)_auto]" key={index}>
          <Field label={index ? "Second option" : "Option"}>
            <input
              className="field"
              list="option-names"
              maxLength={30}
              onChange={(event) => setOption(index, { name: event.target.value })}
              placeholder={index ? "Size" : "Colour"}
              value={option.name}
            />
          </Field>
          <Field label="Choices">
            <input
              className="field"
              onChange={(event) => setOption(index, { values: event.target.value })}
              placeholder={index ? "Small, Medium, Large" : "Blue, Green"}
              value={option.values}
            />
          </Field>
          <button
            className="link w-fit py-3 text-sm"
            onClick={() => onChange({ ...form, options: options.filter((_, at) => at !== index) })}
            type="button"
          >
            Remove<span className="sr-only"> {option.name || "this option"}</span>
          </button>
        </div>
      ))}
      <datalist id="option-names">
        {["Colour", "Size", "Material", "Style"].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {options.length < MOST_OPTIONS ? (
        <button className="btn btn-outline btn-small mt-4" onClick={() => onChange({ ...form, options: [...options, { name: "", values: "" }] })} type="button">
          {options.length ? "Add a second option" : "Add options"}
        </button>
      ) : null}
      {choices.length && choices.length <= MOST_CHOICES ? (
        <table className="mt-5 w-full table-fixed text-left">
          <thead className="text-sm text-muted">
            <tr>
              <th className="pb-2 font-medium" scope="col">Choice</th>
              <th className="w-[104px] pb-2 font-medium sm:w-[150px]" scope="col">Price if different</th>
              <th className="w-[92px] pb-2 pl-3 font-medium sm:w-[130px]" scope="col">How many</th>
            </tr>
          </thead>
          <tbody>
            {choices.map((values) => {
              const key = toKey(values);
              const name = values.join(", ");

              return (
                <tr className="border-t border-line" key={key}>
                  <th className="break-words py-2 pr-3 font-medium" scope="row">{name}</th>
                  <td className="py-2">
                    <input
                      aria-label={`Price of ${name}`}
                      className="field h-11"
                      inputMode="decimal"
                      onChange={(event) => onChange({ ...form, prices: { ...prices, [key]: event.target.value } })}
                      placeholder={usualPrice}
                      value={prices[key] ?? ""}
                    />
                  </td>
                  <td className="py-2 pl-3">
                    <input
                      aria-label={`How many ${name}`}
                      className="field h-11"
                      inputMode="numeric"
                      onChange={(event) => onChange({ ...form, stock: { ...stock, [key]: event.target.value } })}
                      placeholder="0"
                      value={stock[key] ?? ""}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </fieldset>
  );
}

export function readOptionsForm({ optionNames, priceCents, variants = [] }: SellerProduct): OptionsForm {
  const byChoice = (read: (variant: (typeof variants)[number]) => string) =>
    Object.fromEntries(variants.map((variant) => [toKey(variant.optionValues), read(variant)]));

  return {
    options: (optionNames ?? []).map((name, index) => ({ name, values: listValues(variants, index).join(", ") })),
    prices: byChoice((variant) => (variant.priceCents === priceCents ? "" : (variant.priceCents / 100).toFixed(2))),
    stock: byChoice(({ stockQuantity }) => String(stockQuantity))
  };
}

export function findOptionsProblem(form: OptionsForm) {
  const choices = listChoices(form);
  const names = form.options.map(({ name }) => name.trim().toLowerCase());

  if (names.some((name) => !name) || form.options.some(({ values }) => !splitValues(values).length)) {
    return "Name each option and list its choices, or remove it.";
  }

  if (new Set(names).size !== names.length) {
    return "Give the two options different names.";
  }

  if (choices.flat().some((value) => value.length > 60)) {
    return "Keep each choice under 60 characters.";
  }

  if (choices.length > MOST_CHOICES) {
    return `That makes ${choices.length} combinations. ${MOST_CHOICES} is the most one product can have.`;
  }

  if (choices.some((values) => form.prices[toKey(values)]?.trim() && !(Number(form.prices[toKey(values)]) >= 0.01))) {
    return "Enter each choice’s price above zero, or leave it empty.";
  }

  return choices.some((values) => !/^\d*$/.test(form.stock[toKey(values)]?.trim() ?? "")) ? "Enter how many you have of each choice, as a whole number." : "";
}

/** What to save. Stock the seller didn’t touch is left out, so that saving doesn’t undo a sale made in the meantime. */
export function toOptionsInput(form: OptionsForm, usualPriceCents: number, saved?: SellerProduct | null): Pick<SellerProductInput, "optionNames" | "variants"> {
  const savedStock = saved ? readOptionsForm(saved).stock : {};

  return {
    optionNames: form.options.map(({ name }) => name.trim()),
    variants: listChoices(form).map((optionValues) => {
      const key = toKey(optionValues);
      const stock = form.stock[key]?.trim() || "0";

      return {
        optionValues,
        priceCents: form.prices[key]?.trim() ? Math.round(Number(form.prices[key]) * 100) : usualPriceCents,
        stockQuantity: stock === savedStock[key] ? undefined : Number(stock)
      };
    })
  };
}

/** Whether the options use words that weren’t there when we checked the product. */
export function hasNewWords({ options }: OptionsForm, { optionNames = [], variants = [] }: SellerProduct) {
  const checked = new Set([...optionNames, ...variants.flatMap(({ optionValues }) => optionValues)]);

  return options.flatMap(({ name, values }) => [name.trim(), ...splitValues(values)]).some((word) => !checked.has(word));
}

/** Every combination, such as [["Blue", "Small"], ["Blue", "Large"]]. */
function listChoices({ options }: OptionsForm) {
  return options.length
    ? options.reduce<string[][]>((rows, { values }) => rows.flatMap((row) => splitValues(values).map((value) => [...row, value])), [[]])
    : [];
}

function splitValues(values: string) {
  const typed = values.split(",").map((value) => value.trim()).filter(Boolean);

  return typed.filter((value, index) => typed.findIndex((other) => other.toLowerCase() === value.toLowerCase()) === index);
}

function toKey(values: string[]) {
  return JSON.stringify(values).toLowerCase();
}
