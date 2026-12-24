"use client";

import { useCallback, useEffect, useState } from "react";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { DiscountDialog } from "@/components/discounts/discount-dialog";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { type CodeOwner, deleteDiscountCode, type DiscountCode, type DiscountTerms, getDiscountCodes, saveDiscountCode } from "@/lib/discount-codes";
import { describeDiscount } from "@/lib/discounts";
import { formatCount, formatDate, formatMoney, messageFrom, plural } from "@/lib/format";

const intro: Record<CodeOwner, string> = {
  stall: "Shoppers type a code at checkout to pay less. Yours count for things from your stall, and you pay for what they take off.",
  marketplace: "Shoppers type a code at checkout to pay less. These count for every stall. The marketplace pays for them, so stalls still get their full price."
};

export function DiscountCodes({ owner }: { owner: CodeOwner }) {
  const { accessToken } = useAuth();
  const [codes, setCodes] = useState<DiscountCode[] | null>(null);
  /** The code in the form, or "new". */
  const [editing, setEditing] = useState<DiscountCode | "new" | null>(null);
  const [deleting, setDeleting] = useState<DiscountCode | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      setCodes(await getDiscountCodes(accessToken, owner));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the discount codes. Please try again."));
    }
  }, [accessToken, owner]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(terms: DiscountTerms) {
    if (accessToken) {
      setCodes(await saveDiscountCode(accessToken, owner, terms, editing === "new" ? undefined : editing?.id));
      setEditing(null);
      setDone(`${terms.code} is saved.`);
    }
  }

  async function remove({ code, id }: DiscountCode) {
    if (accessToken) {
      setCodes(await deleteDiscountCode(accessToken, owner, id));
      setDeleting(null);
      setDone(`${code} is deleted.`);
    }
  }

  const open = (code: DiscountCode | "new") => {
    setDone("");
    setEditing(code);
  };

  return (
    <>
      <PageHead
        actions={
          codes ? (
            <button className="btn btn-small" onClick={() => open("new")} type="button">
              Make a code
            </button>
          ) : null
        }
        title="Discount codes"
      >
        {intro[owner]}
      </PageHead>
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void load()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {done ? (
        <Notice className="mt-6" tone="good">
          {done}
        </Notice>
      ) : null}

      {codes?.length ? (
        <ul className="mt-8 border-b border-line">
          {codes.map((code) => (
            <CodeRow
              code={code}
              key={code.id}
              onDelete={() => {
                setDone("");
                setDeleting(code);
              }}
              onEdit={() => open(code)}
            />
          ))}
        </ul>
      ) : codes ? (
        <div className="mt-8">
          <Empty title="No codes yet">Make one to say thanks, or to bring people back in a quiet week.</Empty>
        </div>
      ) : error ? null : (
        <Loading>Loading discount codes...</Loading>
      )}

      {editing ? <DiscountDialog onClose={() => setEditing(null)} onSave={save} start={editing === "new" ? null : editing} /> : null}
      {deleting ? (
        <DecisionDialog
          action="Delete"
          needsReason={false}
          onClose={() => setDeleting(null)}
          onDecide={() => remove(deleting)}
          text="Shoppers can’t use it any more. Orders that already did keep their discount."
          title={`Delete ${deleting.code}?`}
        />
      ) : null}
    </>
  );
}

function CodeRow({ code: discount, onDelete, onEdit }: { code: DiscountCode; onDelete: () => void; onEdit: () => void }) {
  const { code, maxUses, minSpendCents, oncePerBuyer, uses } = discount;
  const { dot, label } = describeState(discount);

  return (
    <li className="grid gap-x-6 gap-y-2 border-t border-line py-4 md:grid-cols-[minmax(0,1fr)_170px_200px_110px] md:items-center">
      <div className="min-w-0">
        <h2 className="break-all font-sans text-base font-semibold tracking-normal">{code}</h2>
        <p className="text-sm text-muted">
          {describeDiscount(discount)}
          {minSpendCents ? `, from ${formatMoney(minSpendCents, "USD")}` : ""}
          {oncePerBuyer ? ", once for each person" : ""}
        </p>
      </div>
      <p className="text-sm text-muted">{maxUses ? `Used ${formatCount(uses)} of ${plural(maxUses, "time")}` : `Used ${plural(uses, "time")}`}</p>
      <p className="inline-flex items-center gap-2 font-semibold">
        <span aria-hidden="true" className={`h-2 w-2 flex-none rounded-full ${dot}`} />
        {label}
      </p>
      <div className="flex gap-5 md:justify-end">
        <button aria-label={`Edit ${code}`} className="link py-1.5 text-sm" onClick={onEdit} type="button">
          Edit
        </button>
        <button aria-label={`Delete ${code}`} className="link py-1.5 text-sm" onClick={onDelete} type="button">
          Delete
        </button>
      </div>
    </li>
  );
}

function describeState({ endsAt, maxUses, startsAt, uses }: DiscountCode) {
  const now = Date.now();
  // It ends when its last day does, so just before that is still the last day.
  const lastDay = endsAt && formatDate(new Date(Date.parse(endsAt) - 1).toISOString());

  if (endsAt && Date.parse(endsAt) <= now) {
    return { dot: "bg-edge", label: `Ended ${lastDay}` };
  }

  if (maxUses && uses >= maxUses) {
    return { dot: "bg-edge", label: "Used up" };
  }

  if (Date.parse(startsAt) > now) {
    return { dot: "bg-marigold", label: `Starts ${formatDate(startsAt)}` };
  }

  return { dot: "bg-green", label: lastDay ? `Works until ${lastDay}` : "Works" };
}
