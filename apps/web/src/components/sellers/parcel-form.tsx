"use client";

import { useId, useRef, useState } from "react";
import { ThingsInParcel } from "@/components/sellers/things-in-parcel";
import { Field } from "@/components/ui/field";
import { hasLeftStall, type ParcelInput, type SellerFulfillmentStatus, type SellerOrderItem } from "@/lib/seller-orders";

const statusOptions: { label: string; value: SellerFulfillmentStatus }[] = [
  { label: "Paid, not started", value: "PAID" },
  { label: "Being packed", value: "PROCESSING" },
  { label: "Sent", value: "SHIPPED" },
  { label: "Delivered", value: "DELIVERED" }
];

/** The choice in the list of couriers that asks for a name. */
const ANOTHER = "another";

export type ParcelDraft = {
  status: SellerFulfillmentStatus;
  /** One from the list, ANOTHER, or nothing yet. */
  courier: string;
  otherCourier: string;
  trackingNumber: string;
  /** What the seller chose for this parcel. The rest goes in another one. */
  things: string[];
};

/** What the form shows until the seller changes something. */
export function savedDraft(items: SellerOrderItem[], couriers: string[]): ParcelDraft {
  const [{ courier, sellerFulfillmentStatus, trackingNumber }] = items;
  const isListed = courier !== null && couriers.includes(courier);

  return {
    // What is still at the stall can be at two steps. The parcel isn't further than the first one.
    status: items.some(({ sellerFulfillmentStatus: status }) => status === "PAID") ? "PAID" : sellerFulfillmentStatus,
    courier: courier && !isListed ? ANOTHER : (courier ?? ""),
    otherCourier: courier && !isListed ? courier : "",
    trackingNumber: trackingNumber ?? "",
    things: items.map(({ id }) => id)
  };
}

/** An order can be divided when some of it leaves, or has left already. Until then, all of it is at the stall. */
const canDivide = (items: SellerOrderItem[], status: SellerFulfillmentStatus) => items.length > 1 && (hasLeftStall(status) || hasLeftStall(items[0].sellerFulfillmentStatus));

/** What to save. Something that is still at the stall has no courier yet. */
function readDraft(items: SellerOrderItem[], { courier, otherCourier, status, things, trackingNumber }: ParcelDraft): ParcelInput {
  const itemIds = items.map(({ id }) => id).filter((id) => !canDivide(items, status) || things.includes(id));

  return hasLeftStall(status)
    ? { itemIds, status, courier: (courier === ANOTHER ? otherCourier : courier).trim(), trackingNumber: trackingNumber.trim() }
    : { itemIds, status, courier: "", trackingNumber: "" };
}

type Problem = "courier" | "otherCourier" | "trackingNumber" | "things";

/** Says how far a parcel is. When some of it goes separately, the seller leaves that out. */
export function ParcelForm({
  couriers,
  draft,
  isPending,
  items,
  onDraftChange,
  onSave
}: {
  couriers: string[];
  draft: ParcelDraft;
  isPending: boolean;
  items: SellerOrderItem[];
  onDraftChange: (draft: ParcelDraft) => void;
  onSave: (input: ParcelInput) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const [showsProblems, setShowsProblems] = useState(false);
  const saved = savedDraft(items, couriers);
  const [{ courier: savedCourier, trackingNumber: savedNumber }] = items;
  const next = readDraft(items, draft);
  const hasChanges = next.status !== saved.status || (hasLeftStall(next.status) && (next.courier !== (savedCourier ?? "") || next.trackingNumber !== (savedNumber ?? "")));
  const tellsBuyer = hasChanges && (next.status === "SHIPPED" || (next.status === "DELIVERED" && saved.status !== "DELIVERED"));
  // In the order of the fields, so that the first one can be pointed at.
  const problems: Partial<Record<Problem, string>> = {};

  if (next.status === "SHIPPED" && !draft.courier) problems.courier = "Choose who brings the parcel.";
  if (hasLeftStall(next.status) && draft.courier === ANOTHER && !next.courier) problems.otherCourier = "Enter the courier’s name.";
  if (next.status === "SHIPPED" && !next.trackingNumber) problems.trackingNumber = "Enter the number, so the buyer can follow the parcel.";
  if (!next.itemIds.length) problems.things = "Choose at least one.";

  /** What belongs on the control of a field that may have a problem. */
  const describe = (name: Problem) => ({
    "aria-describedby": showsProblems && problems[name] ? `${id}-${name}` : undefined,
    "aria-invalid": showsProblems && Boolean(problems[name]),
    name
  });
  const explain = (name: Problem) => ({ problem: showsProblems ? problems[name] : undefined, problemId: `${id}-${name}` });

  /** Another choice can bring up a new field, which nobody has had the chance to fill in. */
  function choose(change: Partial<ParcelDraft>) {
    setShowsProblems(false);
    onDraftChange({ ...draft, ...change });
  }

  function save() {
    const [first] = Object.keys(problems);
    setShowsProblems(Boolean(first));

    if (first) {
      form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }

    onSave(next);
  }

  return (
    <form
      className="grid max-w-[440px] grid-cols-2 items-start gap-3 self-start"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      ref={form}
    >
      <Field label="Status">
        <select className="field h-11" onChange={(event) => choose({ status: event.target.value as SellerFulfillmentStatus })} value={draft.status}>
          {statusOptions.map(({ label, value }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {hasLeftStall(draft.status) ? (
        <>
          <Field label="Courier" {...explain("courier")}>
            <select {...describe("courier")} className="field h-11" onChange={(event) => choose({ courier: event.target.value })} value={draft.courier}>
              <option value="">Choose one</option>
              {couriers.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              <option value={ANOTHER}>Another courier</option>
            </select>
          </Field>
          {draft.courier === ANOTHER ? (
            <Field className="col-span-2" hint="Buyers see this name and the number, without a link to follow the parcel." label="Name of the courier" {...explain("otherCourier")}>
              <input
                {...describe("otherCourier")}
                className="field h-11"
                maxLength={60}
                onChange={(event) => onDraftChange({ ...draft, otherCourier: event.target.value })}
                value={draft.otherCourier}
              />
            </Field>
          ) : null}
          <Field className="col-span-2" label="Tracking number" {...explain("trackingNumber")}>
            <input
              {...describe("trackingNumber")}
              className="field h-11"
              maxLength={80}
              onChange={(event) => onDraftChange({ ...draft, trackingNumber: event.target.value })}
              value={draft.trackingNumber}
            />
          </Field>
        </>
      ) : null}
      {hasChanges && canDivide(items, next.status) ? (
        <ThingsInParcel
          className="col-span-2"
          control={describe("things")}
          items={items}
          legend={next.status === "SHIPPED" ? "In this parcel" : "What is this about?"}
          onChange={(things) => onDraftChange({ ...draft, things })}
          things={draft.things}
          {...explain("things")}
        />
      ) : null}
      {/* Beside a single field, it is as far down as the label above that. */}
      <button className={`btn h-11 px-4 ${hasLeftStall(draft.status) ? "col-span-2 justify-self-start" : "mt-[26px]"}`} disabled={!hasChanges || isPending} type="submit">
        {isPending ? "Saving" : tellsBuyer ? "Save and tell the buyer" : "Save"}
      </button>
    </form>
  );
}
