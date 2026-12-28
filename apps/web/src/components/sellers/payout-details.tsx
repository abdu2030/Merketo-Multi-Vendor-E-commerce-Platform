"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { BRAND } from "@/lib/brand";
import { formatDate, problemsFrom } from "@/lib/format";
import { PayoutAccount, savePayoutAccount } from "@/lib/payouts";

/** Where a stall's money goes, and a way to change it. */
export function PayoutDetails({ account, onSaved }: { account: PayoutAccount | null; onSaved: () => Promise<void> }) {
  const [isChanging, setIsChanging] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  return (
    <section className="mt-12 max-w-3xl" id="payout-details">
      <h2 className="text-[1.375rem]">Where your money goes</h2>
      {isSaved ? (
        <Notice className="mt-3" tone="good">
          Saved. We sent you an email about it, so that you know when someone else changes this.
        </Notice>
      ) : null}
      {account ? (
        <p className="mt-3">
          {account.bank}, to the account of {account.holder} that ends in {account.ending}.{" "}
          <span className="text-muted">Since {formatDate(account.since)}.</span>
        </p>
      ) : (
        <p className="mt-3">You haven’t told us yet. We keep your money safe until you do.</p>
      )}
      <button
        className={`btn btn-small mt-4 ${account ? "btn-outline" : ""}`}
        onClick={() => {
          setIsSaved(false);
          setIsChanging(true);
        }}
        type="button"
      >
        {account ? "Change it" : "Add your details"}
      </button>
      {isChanging ? (
        <DetailsDialog
          onClose={() => setIsChanging(false)}
          onSaved={async () => {
            await onSaved();
            setIsChanging(false);
            setIsSaved(true);
          }}
          start={{ bank: account?.bank ?? "", holder: account?.holder ?? "", number: "", password: "" }}
        />
      ) : null}
    </section>
  );
}

function DetailsDialog({ onClose, onSaved, start }: { onClose: () => void; onSaved: () => Promise<void>; start: Parameters<typeof savePayoutAccount>[1] }) {
  const { accessToken } = useAuth();
  const [form, setForm] = useState(start);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSaving(true);

    try {
      await savePayoutAccount(accessToken!, form);
      await onSaved();
    } catch (caught) {
      setError(problemsFrom(caught, "We couldn’t save your details. Please try again."));
      setIsSaving(false);
    }
  }

  const input = (name: keyof typeof form, more: { autoComplete: string; type?: string }) => (
    <input {...more} className="field" name={name} onChange={(event) => setForm({ ...form, [name]: event.target.value })} required value={form[name]} />
  );

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title="Where should your money go?">
      <form className="mt-4 grid gap-5" onSubmit={save}>
        <Field label="Bank or mobile money service">{input("bank", { autoComplete: "off" })}</Field>
        <Field hint="Exactly as the bank has it, or the money comes back." label="Name on the account">
          {input("holder", { autoComplete: "name" })}
        </Field>
        <Field hint="After you save it, we only show you the last four digits." label="Account number, or phone number for mobile money">
          {input("number", { autoComplete: "off" })}
        </Field>
        <Field hint="So that nobody else can send your money to themselves." label={`Your ${BRAND} password`}>
          {input("password", { autoComplete: "current-password", type: "password" })}
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : "Save"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
