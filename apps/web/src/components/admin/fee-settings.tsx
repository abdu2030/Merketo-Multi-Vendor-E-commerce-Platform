"use client";

import { FormEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { SettingsNotice } from "@/components/admin/settings-notice";
import { useSettings } from "@/components/admin/use-settings";
import { Field } from "@/components/ui/field";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { AdminCategory, getAdminCategories } from "@/lib/admin-categories";
import { getAdminFees, NewFees, saveFees } from "@/lib/fees";
import { formatMoney } from "@/lib/format";
import { readPercentage } from "@/lib/percentage";

type Settings = { categories: AdminCategory[]; fees: NewFees };
/** Everything as typed, until it is saved. */
type FeeForm = { others: { categoryId: string; percentage: string }[]; usual: string };

const settings = {
  get: async (accessToken: string): Promise<Settings> => {
    const [fees, categories] = await Promise.all([getAdminFees(accessToken), getAdminCategories(accessToken)]);

    return { categories, fees };
  },
  problems: { load: "We couldn’t load the fees. Please try again.", save: "We couldn’t save the fees. Please try again." },
  put: async (accessToken: string, from: Settings, to: Settings): Promise<Settings> => ({ ...from, fees: await saveFees(accessToken, from.fees, to.fees) }),
  toForm: ({ categories, fees }: Settings): FeeForm => ({
    others: fees.categories
      .map(({ basisPoints, categoryId }) => ({ categoryId, percentage: String(basisPoints / 100) }))
      .sort((a, b) => nameOf(categories, a.categoryId).localeCompare(nameOf(categories, b.categoryId), "en")),
    usual: String(fees.basisPoints / 100)
  })
};

/** What the marketplace keeps of each sale: a usual fee, and other ones for single categories. */
export function FeeSettings() {
  const { change, clear, error, load, save: saveAll, shown, state } = useSettings(settings);
  /** The category in the list below, until it is added. */
  const [chosen, setChosen] = useState("");
  const [isChecked, setIsChecked] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  if (!shown) {
    return (
      <>
        <PageHead title="Fees" />
        {error ? (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void load()} type="button">
              Try again
            </button>
          </Notice>
        ) : (
          <Loading>Loading the fees...</Loading>
        )}
      </>
    );
  }

  const {
    form: { others, usual },
    saved: { categories }
  } = shown;
  const startOver = () => {
    setChosen("");
    setIsChecked(false);
  };

  /** Changes the list, then puts the cursor where someone goes on. */
  const changeOthers = (changed: FeeForm["others"], thenFocus?: string) => {
    flushSync(() => change({ others: changed, usual }));

    if (thenFocus) {
      formRef.current?.querySelector<HTMLElement>(thenFocus)?.focus();
    }
  };

  const add = () => {
    startOver();
    changeOthers([...others, { categoryId: chosen, percentage: "" }], `#fee-${chosen}`);
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clear();

    // Someone who chose a category and forgot to press Add still wants it.
    if (chosen) {
      add();
      return;
    }

    const basisPoints = readPercentage(usual);
    const own = others.flatMap(({ categoryId, percentage }) => {
      const fee = readPercentage(percentage);

      return fee === undefined ? [] : [{ basisPoints: fee, categoryId }];
    });

    flushSync(() => setIsChecked(true));

    if (basisPoints === undefined || own.length !== others.length) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    if (await saveAll({ categories, fees: { basisPoints, categories: own } })) {
      startOver();
    }
  }

  return (
    <>
      <PageHead title="Fees">What we keep of the price when something sells. We keep nothing of what buyers pay for delivery.</PageHead>
      <form className="mt-8 max-w-3xl" noValidate onSubmit={save} ref={formRef}>
        {/* What someone types while it is being saved would be lost. */}
        <fieldset className="min-w-0" disabled={state === "SAVING"}>
          <Percentage id="fee-usual" isChecked={isChecked} label="Usual fee" onChange={(typed) => change({ others, usual: typed })} value={usual} />

          <h2 className="mt-10 text-2xl">Categories with another fee</h2>
          <p className="mt-2 max-w-xl">Such a fee also counts for the categories inside it, unless they have their own.</p>
          {others.length ? (
            <ul className="mt-5 border-b border-line">
              {others.map(({ categoryId, percentage }, index) => {
                const name = nameOf(categories, categoryId);

                return (
                  <li className="border-t border-line py-5" key={categoryId}>
                    <fieldset>
                      <legend className="float-left font-semibold">{name}</legend>
                      <button className="link float-right text-sm" onClick={() => changeOthers(others.filter((_, at) => at !== index), "#fee-category")} type="button">
                        Remove<span className="sr-only"> {name}</span>
                      </button>
                      <div className="clear-both pt-3">
                        <Percentage
                          id={`fee-${categoryId}`}
                          isChecked={isChecked}
                          label="Percentage"
                          onChange={(typed) => changeOthers(others.map((other, at) => (at === index ? { ...other, percentage: typed } : other)))}
                          value={percentage}
                        />
                      </div>
                    </fieldset>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <div className="mt-5 flex max-w-md items-end gap-3">
            <Field className="min-w-0 flex-1" label="Add a category">
              <select className="field" id="fee-category" onChange={(event) => setChosen(event.target.value)} value={chosen}>
                <option value="">Choose one</option>
                {categories
                  .filter(({ id }) => !others.some(({ categoryId }) => categoryId === id))
                  .map(({ id }) => ({ id, name: nameOf(categories, id) }))
                  .sort((a, b) => a.name.localeCompare(b.name, "en"))
                  .map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
              </select>
            </Field>
            <button className="btn btn-outline" disabled={!chosen} onClick={add} type="button">
              Add
            </button>
          </div>
          <p className="mt-5 max-w-xl" role="status">
            {others.length ? "All other categories have the usual fee, except the ones inside these." : "Every category has the usual fee."}
          </p>
          <p className="mt-2 max-w-xl text-muted">
            Sellers see the fees when they apply, when they choose a category, and on their Payouts page. We don’t send them a message about a new one, so tell them before you change it.
          </p>

          <SettingsNotice done="Saved. It counts for every order from now on. Orders already placed keep their fee." error={error} onLoad={() => void load().then(startOver)} state={state} />
          <button className="btn mt-6" type="submit">
            {state === "SAVING" ? "Saving..." : "Save fees"}
          </button>
        </fieldset>
      </form>
    </>
  );
}

function Percentage({ id, isChecked, label, onChange, value }: { id: string; isChecked: boolean; label: string; onChange: (typed: string) => void; value: string }) {
  const basisPoints = readPercentage(value);
  const isWrong = isChecked && basisPoints === undefined;

  return (
    <>
      <Field className="w-32" label={label}>
        <input
          aria-describedby={`${id}-help`}
          aria-invalid={isWrong}
          className="field"
          id={id}
          inputMode="decimal"
          onChange={(event) => onChange(event.target.value)}
          placeholder="10"
          value={value}
        />
      </Field>
      <p className={`mt-2.5 text-sm ${isWrong ? "text-tomato" : "text-muted"}`} id={`${id}-help`}>
        {basisPoints === undefined
          ? "Enter a percentage from 0 to 50, with at most two decimals, such as 10 or 7.25."
          : `When something sells for $100.00, we keep ${formatMoney(basisPoints, "USD")} and the stall gets ${formatMoney(10_000 - basisPoints, "USD")}.`}
      </p>
    </>
  );
}

function nameOf(categories: AdminCategory[], categoryId: string) {
  const category = categories.find(({ id }) => id === categoryId);

  return category ? `${category.parent ? `${category.parent.name}: ` : ""}${category.name}${category.isActive ? "" : " (hidden)"}` : "A category that is gone";
}
