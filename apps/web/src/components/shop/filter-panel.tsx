"use client";

import { ReactNode, useState } from "react";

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
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted">Sort by</span>
      <select
        className="h-11 rounded border-0 bg-paper font-semibold sm:h-[38px]"
        defaultValue={value}
        form={form}
        key={value}
        name="sort"
        onChange={(event) => event.target.form?.requestSubmit()}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
