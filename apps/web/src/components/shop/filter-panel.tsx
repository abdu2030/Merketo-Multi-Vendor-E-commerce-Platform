"use client";

import { ReactNode, useRef, useState } from "react";

/** Filters stay open beside the products, and fold away on small screens. */
export function FilterPanel({ children, count }: { children: ReactNode; count: number }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div>
      <button
        aria-controls="filter-panel"
        aria-expanded={isOpen}
        className="btn btn-outline btn-small w-full lg:hidden"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        {isOpen ? "Hide filters" : count ? `Filters (${count})` : "Filters"}
      </button>
      <div className={`mt-4 lg:mt-0 lg:block ${isOpen ? "" : "hidden"}`} id="filter-panel">
        {children}
      </div>
    </div>
  );
}

/** Belongs to the filter form, and sends it as soon as a new order is chosen. */
export function SortSelect({ form, options, value }: { form: string; options: Array<{ label: string; value: string }>; value: string }) {
  // The arrow keys choose every option they pass, so someone who uses them says when they are there.
  const usesKeys = useRef(false);
  const [isWaiting, setIsWaiting] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label className="flex items-center gap-2">
        <span className="text-muted">Sort by</span>
        <select
          className="h-11 rounded border-0 bg-paper font-semibold sm:h-[38px]"
          defaultValue={value}
          form={form}
          name="sort"
          onChange={(event) => {
            if (usesKeys.current) {
              setIsWaiting(event.target.value !== value);
            } else {
              event.target.form?.requestSubmit();
            }
          }}
          onKeyDown={() => {
            usesKeys.current = true;
          }}
          onPointerDown={() => {
            usesKeys.current = false;
          }}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {isWaiting ? (
        <button className="btn btn-outline btn-small" form={form} type="submit">
          Sort
        </button>
      ) : null}
    </div>
  );
}
