"use client";

import { listChoices, type OptionsForm, toKey } from "@/lib/option-form";

/** A row for every combination, with how many there are of it and its own price. */
export function OptionGrid({ form, onChange, usualPrice }: { form: OptionsForm; onChange: (form: OptionsForm) => void; usualPrice: string }) {
  const { prices, stock } = form;

  return (
    <>
      <table className="mt-5 w-full table-fixed text-left">
        <thead className="text-sm text-muted">
          <tr>
            <th className="pb-2 font-medium" scope="col">Choice</th>
            <th className="w-[104px] pb-2 font-medium sm:w-[150px]" scope="col">Price if different</th>
            <th className="w-[92px] pb-2 pl-3 font-medium sm:w-[130px]" scope="col">How many</th>
          </tr>
        </thead>
        <tbody>
          {listChoices(form).map((values) => {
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
                    value={stock[key] ?? ""}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-sm text-muted">Type 0 for sold out. Leave a box empty if you don’t make that one.</p>
    </>
  );
}
