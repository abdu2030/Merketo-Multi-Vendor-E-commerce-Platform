"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { OptionGrid } from "@/components/sellers/option-grid";
import { Field } from "@/components/ui/field";
import { Close } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { addValues, findOptionsProblem, listChoices, MOST_CHOICES, MOST_OPTIONS, type OptionsForm, toKey, withOptions } from "@/lib/option-form";
import type { FormPhoto } from "@/lib/product-form";

/** The sizes, colours and other options of a product, with the stock, price and photo of each. */
export function OptionEditor({ form, onChange, photos, usualPrice }: { form: OptionsForm; onChange: (form: OptionsForm) => void; photos: FormPhoto[]; usualPrice: string }) {
  const { options } = form;
  const addButton = useRef<HTMLButtonElement>(null);
  const count = listChoices(form).length;
  const setOption = (index: number, change: Partial<OptionsForm["options"][number]>) =>
    onChange(withOptions(form, options.map((option, at) => (at === index ? { ...option, ...change } : option))));

  return (
    <fieldset className="border-t border-line pt-5">
      <legend className="float-left w-full font-semibold">Sizes, colours and other options</legend>
      <p className="clear-both pt-1 text-sm text-muted">
        {options.length ? "Type a choice and press Enter. Shoppers see them in this order." : "Does it come in more than one size, colour or style?"}
      </p>
      {options.map((option, index) => (
        <div className="mt-4 grid items-start gap-x-4 gap-y-3 sm:grid-cols-[160px_minmax(0,1fr)_auto]" key={index}>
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
          <Choices example={index ? "Small" : "Blue"} onChange={(values) => setOption(index, { values })} values={option.values} />
          <button
            className="link w-fit py-3 text-sm sm:mt-6"
            onClick={() => {
              flushSync(() => onChange(withOptions(form, options.filter((_, at) => at !== index))));
              addButton.current?.focus();
            }}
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
        <button className="btn btn-outline btn-small mt-4" onClick={() => onChange({ ...form, options: [...options, { name: "", values: [] }] })} ref={addButton} type="button">
          {options.length ? "Add a second option" : "Add options"}
        </button>
      ) : null}
      {count && count <= MOST_CHOICES ? <OptionGrid form={form} onChange={onChange} usualPrice={usualPrice} /> : null}
      {options.length && photos.length > 1 ? <OptionPhotos form={form} onChange={onChange} photos={photos} /> : null}
      {findOptionsProblem(form) ? <p className="mt-3 text-sm text-tomato">{findOptionsProblem(form)}</p> : null}
    </fieldset>
  );
}

/** Each choice becomes a tag with a button to take it away. */
function Choices({ example, onChange, values }: { example: string; onChange: (values: string[]) => void; values: string[] }) {
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLInputElement>(null);

  const add = (text: string, rest = "") => {
    if (text.trim()) {
      onChange(addValues(values, text));
    }

    setTyped(rest);
  };

  return (
    <div>
      <Field label="Choices">
        <input
          className="field"
          enterKeyHint="done"
          maxLength={500}
          onBlur={() => add(typed)}
          onChange={({ target }) => {
            const end = target.value.lastIndexOf(",");
            return end < 0 ? setTyped(target.value) : add(target.value.slice(0, end), target.value.slice(end + 1).trimStart());
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add(typed);
            }
          }}
          placeholder={values.length ? "Add another" : `Such as ${example}`}
          ref={box}
          value={typed}
        />
      </Field>
      {values.length ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {values.map((value) => (
            <li className="flex min-w-0 max-w-full items-center rounded bg-linen pl-3 text-sm font-medium" key={value}>
              <span className="min-w-0 break-words py-1.5">{value}</span>
              <button
                aria-label={`Remove ${value}`}
                className="flex-none p-3 hover:text-tomato sm:p-2.5"
                onClick={() => {
                  onChange(values.filter((other) => other !== value));
                  box.current?.focus();
                }}
                type="button"
              >
                <Close size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A photo for each colour, or whatever the first option is. */
function OptionPhotos({ form, onChange, photos }: { form: OptionsForm; onChange: (form: OptionsForm) => void; photos: FormPhoto[] }) {
  const [{ name, values }] = form.options;
  const choose = (value: string, photo: string) => onChange({ ...form, photos: { ...form.photos, [toKey([value])]: photo } });

  return values.length ? (
    <div className="mt-6">
      <p className="text-sm font-medium">Photo for each {name.trim().toLowerCase() || "choice"} (optional)</p>
      <p className="mt-1 text-sm text-muted">Shoppers see it when they choose. Without one, they see your main photo.</p>
      {values.map((value) => {
        const chosen = form.photos[toKey([value])];

        return (
          <fieldset className="mt-3 flex flex-wrap items-center gap-1.5" key={value}>
            <legend className="mb-1 break-words font-medium sm:float-left sm:mb-0 sm:mr-3 sm:w-24">{value}</legend>
            {photos.map(({ key, url }, index) => (
              <label className="photo-choice" key={key}>
                <input aria-label={`Photo ${index + 1}`} checked={chosen === key} className="sr-only" name={`photo-${value}`} onChange={() => choose(value, key)} type="radio" />
                <Photo alt="" className="h-14 w-14" src={url} />
              </label>
            ))}
            {photos.some(({ key }) => key === chosen) ? (
              <button className="link ml-2 text-sm" onClick={() => choose(value, "")} type="button">
                Clear<span className="sr-only"> the photo for {value}</span>
              </button>
            ) : null}
          </fieldset>
        );
      })}
    </div>
  ) : null;
}
