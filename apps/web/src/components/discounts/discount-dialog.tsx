"use client";

import { FormEvent, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import type { DiscountCode, DiscountTerms } from "@/lib/discount-codes";
import { type DiscountKind, tidyCode } from "@/lib/discounts";
import { messageFrom, toCents } from "@/lib/format";

const HIGHEST_PERCENT = 90;

/** Everything as typed, until it is saved. */
type CodeForm = {
  code: string;
  kind: DiscountKind;
  amount: string;
  minSpend: string;
  /** Days such as "2026-12-28", where the person is. */
  firstDay: string;
  lastDay: string;
  maxUses: string;
  oncePerBuyer: boolean;
};

export function DiscountDialog({ onClose, onSave, start }: { onClose: () => void; onSave: (terms: DiscountTerms) => Promise<void>; start: DiscountCode | null }) {
  const [form, setForm] = useState(() => toForm(start));
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const field = (name: Exclude<keyof CodeForm, "oncePerBuyer">) => ({
    className: "field",
    onChange: (event: { target: { value: string } }) => setForm((current) => ({ ...current, [name]: event.target.value })),
    value: form[name]
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Half a date looks like none at all, and the code would never end.
    const hasHalfDate = [...event.currentTarget.querySelectorAll<HTMLInputElement>('[type="date"]')].some(({ validity }) => validity.badInput);
    const terms = hasHalfDate ? "Enter a whole date that exists, or leave it empty." : readForm(form, start);

    if (typeof terms === "string") {
      setError(terms);
      return;
    }

    setIsSaving(true);
    setError("");

    try {
      await onSave(terms);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t save the code. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog onClose={onClose} title={start ? `Edit ${start.code}` : "Make a code"}>
      <form className="mt-5 grid gap-5 sm:grid-cols-2" noValidate onSubmit={handleSubmit}>
        <Field className="sm:col-span-2" hint="4 to 20 letters and numbers." label="Code">
          <input {...field("code")} autoCapitalize="characters" autoComplete="off" maxLength={40} placeholder="SPRING10" spellCheck={false} />
        </Field>
        <Field className={form.kind === "FREE_DELIVERY" ? "sm:col-span-2" : ""} label="What it does">
          <select {...field("kind")}>
            <option value="PERCENT">A percentage off</option>
            <option value="AMOUNT">An amount off</option>
            <option value="FREE_DELIVERY">Free delivery</option>
          </select>
        </Field>
        {form.kind === "FREE_DELIVERY" ? null : (
          <Field label={form.kind === "PERCENT" ? "Percentage" : "Amount in dollars"}>
            <input {...field("amount")} inputMode={form.kind === "PERCENT" ? "numeric" : "decimal"} placeholder={form.kind === "PERCENT" ? "10" : "5.00"} />
          </Field>
        )}
        <Field label="First day (optional)">
          <input {...field("firstDay")} type="date" />
        </Field>
        <Field label="Last day (optional)">
          <input {...field("lastDay")} type="date" />
        </Field>
        <Field hint="In dollars, without delivery." label="Smallest order (optional)">
          <input {...field("minSpend")} inputMode="decimal" placeholder="Any order" />
        </Field>
        <Field hint="By everyone together." label="Most times it can be used (optional)">
          <input {...field("maxUses")} inputMode="numeric" placeholder="No limit" />
        </Field>
        <label className="flex w-fit items-center gap-2.5 sm:col-span-2">
          <input
            checked={form.oncePerBuyer}
            className="tick"
            onChange={(event) => setForm((current) => ({ ...current, oncePerBuyer: event.target.checked }))}
            type="checkbox"
          />
          Each person can use it once
        </label>
        {error ? <Notice className="sm:col-span-2">{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6 sm:col-span-2">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : "Save code"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function toForm(code: DiscountCode | null): CodeForm {
  const inDollars = (cents: number) => (cents / 100).toFixed(2);

  return {
    code: code?.code ?? "",
    kind: code?.kind ?? "PERCENT",
    amount: !code || code.kind === "FREE_DELIVERY" ? "" : code.kind === "AMOUNT" ? inDollars(code.amount) : String(code.amount),
    minSpend: code?.minSpendCents ? inDollars(code.minSpendCents) : "",
    firstDay: code ? toDay(Date.parse(code.startsAt)) : "",
    lastDay: code?.endsAt ? toDay(Date.parse(code.endsAt) - 1) : "",
    maxUses: code?.maxUses ? String(code.maxUses) : "",
    oncePerBuyer: code?.oncePerBuyer ?? false
  };
}

/** What to save, or what is wrong with what was typed. */
function readForm(form: CodeForm, start: DiscountCode | null): DiscountTerms | string {
  const before = toForm(start);
  const code = tidyCode(form.code);
  const amount = { PERCENT: readCount(form.amount), AMOUNT: toCents(form.amount), FREE_DELIVERY: 0 }[form.kind];
  const minSpendCents = form.minSpend.trim() ? toCents(form.minSpend) : null;
  const maxUses = form.maxUses.trim() ? readCount(form.maxUses) : null;

  if (!/^[A-Z0-9]{4,20}$/.test(code)) {
    return "Use 4 to 20 letters and numbers for the code, such as SPRING10.";
  }

  if (form.kind === "PERCENT" && (!amount || amount > HIGHEST_PERCENT)) {
    return `Enter a percentage from 1 to ${HIGHEST_PERCENT}, as a whole number.`;
  }

  if (amount === undefined || (form.kind === "AMOUNT" && !amount)) {
    return "Enter how much the code takes off, such as 5.00.";
  }

  if (form.firstDay && form.lastDay && form.lastDay < form.firstDay) {
    return "The last day can’t be before the first.";
  }

  if (minSpendCents === undefined || minSpendCents === 0) {
    return "Enter the smallest order that the code works for, such as 50.00, or leave it empty.";
  }

  if (maxUses === undefined || maxUses === 0) {
    return "Enter how many times the code can be used, or leave it empty.";
  }

  return {
    code,
    kind: form.kind,
    amount,
    minSpendCents,
    // A day that nobody touched stays as it is, or saving from another time zone would move it.
    startsAt: start && form.firstDay === before.firstDay ? start.startsAt : form.firstDay ? startOf(form.firstDay) : null,
    endsAt: start && form.lastDay === before.lastDay ? start.endsAt : form.lastDay ? startOf(form.lastDay, 1) : null,
    maxUses,
    oncePerBuyer: form.oncePerBuyer
  };
}

function readCount(value: string) {
  return /^\d{1,6}$/.test(value.trim()) ? Number(value) : undefined;
}

/** Midnight at the start of a day, or of one so many days later, where the person is. */
function startOf(day: string, later = 0) {
  const [year, month, date] = day.split("-").map(Number);

  return new Date(year, month - 1, date + later).toISOString();
}

function toDay(time: number) {
  const date = new Date(time);

  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}
