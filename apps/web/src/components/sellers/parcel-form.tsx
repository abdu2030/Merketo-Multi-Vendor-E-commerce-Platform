"use client";

import { useId, useRef, useState } from "react";
import { Field } from "@/components/ui/field";
import type { SellerFulfillmentStatus, SellerOrderItem } from "@/lib/seller-orders";

const statusOptions: Array<{ label: string; value: SellerFulfillmentStatus }> = [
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
};

/** What the form shows until the seller changes something. */
export function savedDraft({ courier, sellerFulfillmentStatus: status, trackingNumber }: SellerOrderItem, couriers: string[]): ParcelDraft {
  const isListed = courier !== null && couriers.includes(courier);

  return {
    status: statusOptions.some(({ value }) => value === status) ? status : "PAID",
    courier: courier && !isListed ? ANOTHER : (courier ?? ""),
    otherCourier: courier && !isListed ? courier : "",
    trackingNumber: trackingNumber ?? ""
  };
}

const hasLeftStall = (status: SellerFulfillmentStatus) => status === "SHIPPED" || status === "DELIVERED";

/** What to save. Something that is still at the stall has no courier yet. */
export function readDraft({ courier, otherCourier, status, trackingNumber }: ParcelDraft) {
  return hasLeftStall(status)
    ? { status, courier: (courier === ANOTHER ? otherCourier : courier).trim(), trackingNumber: trackingNumber.trim() }
    : { status, courier: "", trackingNumber: "" };
}

/** Says how far something is, and who brings it. */
export function ParcelForm({
  couriers,
  draft,
  isPending,
  item,
  onDraftChange,
  onSave,
  sentAlready
}: {
  couriers: string[];
  draft: ParcelDraft;
  isPending: boolean;
  item: SellerOrderItem;
  onDraftChange: (draft: ParcelDraft) => void;
  onSave: (draft: ParcelDraft) => void;
  /** Something else from the same order that is on its way, most likely in the same parcel. */
  sentAlready?: SellerOrderItem;
}) {
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const [showsProblems, setShowsProblems] = useState(false);
  const next = readDraft(draft);
  const hasChanges =
    next.status !== item.sellerFulfillmentStatus ||
    (hasLeftStall(next.status) && (next.courier !== (item.courier ?? "") || next.trackingNumber !== (item.trackingNumber ?? "")));
  // In the order of the fields, so that the first one can be pointed at.
  const problems: Partial<Record<"courier" | "otherCourier" | "trackingNumber", string>> = {};

  if (hasLeftStall(next.status) && draft.courier === ANOTHER && !next.courier) problems.otherCourier = "Enter the courier’s name.";

  if (next.status === "SHIPPED") {
    if (!draft.courier) problems.courier = "Choose who brings the parcel.";
    if (!next.trackingNumber) problems.trackingNumber = "Enter the number, so the buyer can follow the parcel.";
  }

  /** What belongs on the control of a field that may have a problem. */
  const describe = (name: keyof typeof problems) => ({
    "aria-describedby": showsProblems && problems[name] ? `${id}-${name}` : undefined,
    "aria-invalid": showsProblems && Boolean(problems[name]),
    name
  });
  const explain = (name: keyof typeof problems) => ({ problem: showsProblems ? problems[name] : undefined, problemId: `${id}-${name}` });

  function chooseStatus(status: SellerFulfillmentStatus) {
    const isBlank = !draft.courier && !draft.trackingNumber;

    setShowsProblems(false);
    onDraftChange(sentAlready && isBlank && hasLeftStall(status) ? { ...savedDraft(sentAlready, couriers), status } : { ...draft, status });
  }

  function chooseCourier(courier: string) {
    // Another choice can bring up a new field, which nobody has had the chance to fill in.
    setShowsProblems(false);
    onDraftChange({ ...draft, courier });
  }

  function save() {
    const [first] = Object.keys(problems);
    setShowsProblems(Boolean(first));

    if (first) {
      (form.current?.elements.namedItem(first) as HTMLElement | null)?.focus();
      return;
    }

    onSave(draft);
  }

  return (
    <form
      className="grid max-w-[440px] grid-cols-2 items-start gap-3 self-start xl:col-start-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      ref={form}
    >
      <Field label="Status">
        <select className="field h-11" onChange={(event) => chooseStatus(event.target.value as SellerFulfillmentStatus)} value={draft.status}>
          {statusOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </Field>
      {hasLeftStall(draft.status) ? (
        <>
          <Field label="Courier" {...explain("courier")}>
            <select {...describe("courier")} className="field h-11" onChange={(event) => chooseCourier(event.target.value)} value={draft.courier}>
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
          <Field label="Tracking number" {...explain("trackingNumber")}>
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
      {/* As far down as the labels above the other fields. */}
      <button className="btn mt-[26px] h-11 px-4" disabled={!hasChanges || isPending} type="submit">
        {isPending ? "Saving" : "Save"}
      </button>
    </form>
  );
}
