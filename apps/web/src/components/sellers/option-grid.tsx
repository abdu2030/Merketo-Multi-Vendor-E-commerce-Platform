"use client";

import { type KeyboardEvent, useState } from "react";
import { listChoices, type OptionsForm, toKey } from "@/lib/option-form";

const kinds = { stock: "How many", prices: "Prices" } as const;

type Kind = keyof typeof kinds;

/** A box for every combination. Two options make a grid, such as colours down the side and sizes along the top. */
export function OptionGrid({ form, onChange, usualPrice }: { form: OptionsForm; onChange: (form: OptionsForm) => void; usualPrice: string }) {
  const [kind, setKind] = useState<Kind>("stock");
  const [forAll, setForAll] = useState("");
  const [first, second] = form.options.filter(({ values }) => values.length);
  const choices = listChoices(form);

  const box = (of: Kind, values: string[]) => {
    const key = toKey(values);
    const name = values.join(", ");
    const isMade = Boolean(form.stock[key]?.trim());

    return (
      <input
        aria-label={of === "stock" ? `How many ${name}` : `Price of ${name}`}
        className="field h-11 min-w-[72px] px-2.5"
        disabled={of === "prices" && !isMade}
        inputMode={of === "stock" ? "numeric" : "decimal"}
        onChange={({ target }) => onChange({ ...form, [of]: { ...form[of], [key]: target.value } })}
        onKeyDown={goToNextRow}
        placeholder={of === "prices" && isMade ? usualPrice : ""}
        value={form[of][key] ?? ""}
      />
    );
  };

  const fillAll = () => {
    const made = choices.filter((values) => form.stock[toKey(values)]?.trim());
    const filled = (made.length ? made : choices).map((values) => [toKey(values), forAll.trim()]);
    onChange({ ...form, [kind]: { ...form[kind], ...Object.fromEntries(filled) } });
    setForAll("");
  };

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        {second ? (
          <div className="flex gap-2">
            {(Object.keys(kinds) as Kind[]).map((of) => (
              <button aria-pressed={kind === of} className="chip" key={of} onClick={() => setKind(of)} type="button">
                {kinds[of]}
              </button>
            ))}
          </div>
        ) : null}
        {choices.length > 1 ? (
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2.5 text-sm font-medium">
              Same for all
              <input
                className="field h-11 w-24 px-2.5 sm:h-[38px]"
                inputMode={kind === "stock" ? "numeric" : "decimal"}
                onChange={({ target }) => setForAll(target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    fillAll();
                  }
                }}
                value={forAll}
              />
            </label>
            <button className="btn btn-outline btn-small" disabled={!forAll.trim()} onClick={fillAll} type="button">
              Set
            </button>
          </div>
        ) : null}
      </div>
      <div className="mt-3 overflow-x-auto pb-1">
        <table className={second ? "text-left" : "w-full max-w-lg table-fixed text-left"}>
          <thead className="text-sm text-muted">
            <tr>
              <th className="sticky left-0 bg-paper pb-2 pr-3 font-medium" scope="col">
                {first.name.trim() || "Choice"}
              </th>
              {(second?.values ?? ["How many", "Price if different"]).map((head) => (
                <th className="max-w-[140px] break-words px-1 pb-2 font-medium" key={head} scope="col">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {first.values.map((value) => (
              <tr className="border-t border-line" key={value}>
                <th className="sticky left-0 max-w-[130px] break-words bg-paper py-1.5 pr-3 font-medium" scope="row">
                  {value}
                </th>
                {second ? (
                  second.values.map((other) => (
                    <td className="px-1 py-1.5" key={other}>
                      {box(kind, [value, other])}
                    </td>
                  ))
                ) : (
                  <>
                    <td className="px-1 py-1.5">{box("stock", [value])}</td>
                    <td className="px-1 py-1.5">{box("prices", [value])}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-muted">
        {kind === "prices" ? "Leave a price empty to use the usual one." : "Type 0 for sold out. Leave a box empty if you don’t make that one."}
      </p>
    </div>
  );
}

/** Enter and the arrows go up and down a column, like in a spreadsheet. */
function goToNextRow(event: KeyboardEvent<HTMLInputElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1, Enter: 1 }[event.key];
  const cell = event.currentTarget.closest("td");
  const row = cell?.closest("tr");

  if (step && cell && row) {
    event.preventDefault();
    const next = step > 0 ? row.nextElementSibling : row.previousElementSibling;
    const box = next?.children[cell.cellIndex]?.querySelector("input");
    box?.focus();
    box?.select();
  }
}
