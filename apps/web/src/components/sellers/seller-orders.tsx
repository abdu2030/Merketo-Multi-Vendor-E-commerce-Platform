"use client";

import Link from "@/components/ui/link";
import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { DueDay } from "@/components/sellers/due-day";
import { GiveBackDialog } from "@/components/orders/give-back-dialog";
import { needsSending, useSeller } from "@/components/sellers/seller-shell";
import { Field } from "@/components/ui/field";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { addressLines, type DeliveryAddress } from "@/lib/addresses";
import { ApiError } from "@/lib/api";
import { formatDate, formatMoney, messageFrom } from "@/lib/format";
import { giveBackAsSeller, type GiveBackChoice } from "@/lib/refunds";
import { isOpen } from "@/lib/returns";
import {
  getSellerOrders,
  SellerFulfillmentStatus,
  SellerOrderItem,
  SellerOrdersResponse,
  updateSellerOrderFulfillment,
} from "@/lib/seller-orders";

const statusOptions: Array<{ label: string; value: SellerFulfillmentStatus | "" }> = [
  { label: "All", value: "" },
  { label: "Paid", value: "PAID" },
  { label: "Being packed", value: "PROCESSING" },
  { label: "Sent", value: "SHIPPED" },
  { label: "Delivered", value: "DELIVERED" },
  { label: "Cancelled", value: "CANCELLED" },
  { label: "Refunded", value: "REFUNDED" }
];

const editableStatusOptions: Array<{ label: string; value: SellerFulfillmentStatus }> = [
  { label: "Paid, not started", value: "PAID" },
  { label: "Being packed", value: "PROCESSING" },
  { label: "Sent", value: "SHIPPED" },
  { label: "Delivered", value: "DELIVERED" }
];

const isClosed = ({ sellerFulfillmentStatus: status }: SellerOrderItem) => status === "CANCELLED" || status === "REFUNDED";

/** The choice in the list of couriers that asks for a name. */
const ANOTHER = "another";

type FulfillmentDraft = {
  status: SellerFulfillmentStatus;
  /** One from the list, ANOTHER, or nothing yet. */
  courier: string;
  otherCourier: string;
  trackingNumber: string;
};

/** What the form shows until the seller changes something. */
function savedDraft({ courier, sellerFulfillmentStatus: status, trackingNumber }: SellerOrderItem, couriers: string[]): FulfillmentDraft {
  const isListed = courier !== null && couriers.includes(courier);

  return {
    status: editableStatusOptions.some(({ value }) => value === status) ? status : "PAID",
    courier: courier && !isListed ? ANOTHER : (courier ?? ""),
    otherCourier: courier && !isListed ? courier : "",
    trackingNumber: trackingNumber ?? ""
  };
}

/** The buyer, the seller or an administrator was first. */
const hasChanged = (error: unknown): error is ApiError => error instanceof ApiError && error.status === 409;
const hasLeftStall = (status: SellerFulfillmentStatus) => status === "SHIPPED" || status === "DELIVERED";

/** What to save. Something that is still at the stall has no courier yet. */
function readDraft({ courier, otherCourier, status, trackingNumber }: FulfillmentDraft) {
  return hasLeftStall(status)
    ? { status, courier: (courier === ANOTHER ? otherCourier : courier).trim(), trackingNumber: trackingNumber.trim() }
    : { status, courier: "", trackingNumber: "" };
}

export function SellerOrders() {
  const { accessToken } = useAuth();
  const { orders: allOrders, refresh, returns } = useSeller();
  const [status, setStatus] = useState<SellerFulfillmentStatus | "">("");
  const [orders, setOrders] = useState<SellerOrdersResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, FulfillmentDraft>>({});
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [reloads, setReloads] = useState(0);
  const reload = () => setReloads((count) => count + 1);

  useEffect(() => {
    // Someone can switch tabs before an answer arrives, so ignore the late one.
    let isCurrent = true;

    async function load(token: string) {
      setIsLoading(true);
      setLoadError("");

      try {
        const next = await getSellerOrders(token, status || undefined);
        if (isCurrent) setOrders(next);
      } catch (caughtError) {
        if (isCurrent) setLoadError(messageFrom(caughtError, "We couldn’t load your orders. Please try again."));
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    if (accessToken) {
      void load(accessToken);
    }

    return () => {
      isCurrent = false;
    };
  }, [accessToken, reloads, status]);

  const isListed = Boolean(orders);

  useEffect(() => {
    // The page for today links to one order, which is only here once the list is.
    const row = isListed ? document.getElementById(window.location.hash.slice(1)) : null;

    if (row) {
      row.tabIndex = -1;
      row.focus();
    }
  }, [isListed]);

  function showNewest() {
    void refresh();
    reload();
  }

  async function saveFulfillment(item: SellerOrderItem, draft: FulfillmentDraft) {
    if (!accessToken || pendingItemId) {
      return;
    }

    setPendingItemId(item.id);
    setError("");
    setSuccess("");

    try {
      const saved = await updateSellerOrderFulfillment(accessToken, item.id, readDraft(draft));
      setOrders((current) => current && { ...current, items: current.items.map((other) => (other.id === saved.id ? saved : other)) });
      setDrafts((current) => {
        const { [item.id]: latest, ...others } = current;

        // What someone typed while it was being saved isn't saved yet.
        return latest === draft ? others : current;
      });
      setSuccess(`Saved. The buyer can see the change to ${item.productTitle}.`);
      showNewest();
    } catch (caughtError) {
      setError(messageFrom(caughtError, "We couldn’t save that. Please try again."));
      if (hasChanged(caughtError)) showNewest();
    } finally {
      setPendingItemId(null);
    }
  }

  async function giveBack(item: SellerOrderItem, choice: GiveBackChoice) {
    if (!accessToken) {
      return;
    }

    setError("");
    setSuccess("");

    try {
      await giveBackAsSeller(accessToken, item.order.id, choice);
    } catch (caughtError) {
      if (!hasChanged(caughtError)) {
        throw caughtError;
      }

      setRefundingId(null);
      setError(caughtError.message);
      showNewest();
      return;
    }

    const cents = choice.items.reduce((total, { amountCents }) => total + amountCents, choice.deliveryCents);

    setRefundingId(null);
    showNewest();
    setSuccess(cents ? `The buyer of ${item.order.orderNumber} gets ${formatMoney(cents, item.payment?.currency ?? "USD")} back.` : `Cancelled in ${item.order.orderNumber}.`);
  }

  // The list on this page knows about the last save first. The other one also has what the tab above leaves out.
  const everything = new Map([...(allOrders?.items ?? []), ...(orders?.items ?? [])].map((item) => [item.id, item]));
  const refunding = refundingId ? everything.get(refundingId) : undefined;
  const findOrder = ({ order }: SellerOrderItem) => [...everything.values()].filter((other) => other.order.id === order.id);
  const findSentWith = ({ id, order }: SellerOrderItem) =>
    [...everything.values()].find((other) => other.order.id === order.id && other.id !== id && other.sellerFulfillmentStatus === "SHIPPED");

  return (
    <>
      <PageHead title="Orders" />

      <div className="-mx-4 mt-5 flex gap-7 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        {statusOptions.map((option) => (
          <button
            aria-pressed={status === option.value}
            className="h-12 flex-none border-b-[3px] border-transparent pt-[3px] font-medium aria-pressed:border-green focus-visible:-outline-offset-2"
            key={option.label}
            onClick={() => {
              setError("");
              setStatus(option.value);
            }}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>

      {loadError || error ? (
        <Notice className="mt-6">
          {loadError || error}{" "}
          {orders ? null : (
            <button className="link" onClick={reload} type="button">
              Try again
            </button>
          )}
        </Notice>
      ) : null}
      {success ? (
        <Notice className="mt-6" tone="good">
          {success}
        </Notice>
      ) : null}

      {isLoading && !orders ? <Loading>Loading your orders...</Loading> : null}
      {orders?.items.length ? (
        <ul aria-busy={isLoading} className="border-b border-line">
          {orders.items.map((item) => (
            <OrderRow
              couriers={orders.couriers}
              draft={drafts[item.id] ?? savedDraft(item, orders.couriers)}
              isPending={pendingItemId === item.id}
              item={item}
              key={item.id}
              onDraftChange={(draft) => setDrafts((current) => ({ ...current, [item.id]: draft }))}
              onRefund={() => setRefundingId(item.id)}
              onSave={(draft) => void saveFulfillment(item, draft)}
              sentAlready={findSentWith(item)}
            />
          ))}
        </ul>
      ) : orders && !isLoading ? (
        <div className="mt-6">
          <Empty title={status ? "No orders like that" : "No orders yet"}>
            {status ? "Choose another group above." : "Orders show up here as soon as they’re paid."}
          </Empty>
        </div>
      ) : null}

      {refunding ? (
        <GiveBackDialog
          currency={refunding.payment?.currency ?? "USD"}
          left={refunding.left}
          onClose={() => setRefundingId(null)}
          onGiveBack={(choice) => giveBack(refunding, choice)}
          returnsHref={returns?.returns.some((one) => one.orderId === refunding.order.id && isOpen(one)) ? "/dashboard/seller/returns" : undefined}
          startWith={refunding.id}
          things={findOrder(refunding).map(({ id, optionLabel, productTitle, quantity, sellerFulfillmentStatus }) => ({
            id,
            name: quantity > 1 ? `${productTitle} × ${quantity}` : productTitle,
            optionLabel,
            status: sellerFulfillmentStatus
          }))}
          title={`Give money back for ${refunding.order.orderNumber}`}
        />
      ) : null}
    </>
  );
}

function OrderRow({
  couriers,
  draft,
  isPending,
  item,
  onDraftChange,
  onRefund,
  onSave,
  sentAlready
}: {
  couriers: string[];
  draft: FulfillmentDraft;
  isPending: boolean;
  item: SellerOrderItem;
  onDraftChange: (draft: FulfillmentDraft) => void;
  onRefund: () => void;
  onSave: (draft: FulfillmentDraft) => void;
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
    <li className="grid gap-x-8 gap-y-4 border-t border-line py-5 first:border-t-0 focus:bg-linen focus:ring-[10px] focus:ring-linen xl:grid-cols-[minmax(0,1fr)_minmax(0,200px)_440px]" id={item.id}>
      <div className="flex min-w-0 gap-4">
        <Photo alt="" className="h-[72px] w-[72px] flex-none" src={item.productImage} />
        <div className="min-w-0">
          <h2 className="break-words font-sans text-base font-medium tracking-normal">
            <Link className="py-1 underline-offset-4 hover:underline" href={`/products/${item.product.slug}`}>
              {item.productTitle}
            </Link>
            {item.quantity > 1 ? ` × ${item.quantity}` : ""}
          </h2>
          {item.optionLabel ? <p className="break-words font-semibold">{item.optionLabel}</p> : null}
          <p className="break-words text-sm text-muted">
            {item.order.orderNumber}, {item.buyer.fullName}
          </p>
          <p className="text-sm text-muted">
            Paid {formatDate(item.order.placedAt)}, {formatMoney(item.totalCents, item.payment?.currency ?? "USD")}
          </p>
          {item.delivery ? (
            <p className="text-sm text-muted">
              Delivery for the whole order: {item.delivery.priceCents ? formatMoney(item.delivery.priceCents, item.payment?.currency ?? "USD") : "free"}
            </p>
          ) : null}
          {item.discount ? (
            <p className="text-sm text-muted">
              Your code {item.discount.code} took {formatMoney(item.discount.cents, item.payment?.currency ?? "USD")} off this order
            </p>
          ) : null}
          {item.refunds.map(({ amountCents, createdAt, decidedBy, id, reason }) => (
            <p className="break-words text-sm text-muted" key={id}>
              {{ ADMIN: "Velabro gave", BUYER: "The buyer cancelled and got", SELLER: "You gave" }[decidedBy]} {formatMoney(amountCents, item.payment?.currency ?? "USD")} back for this order on {formatDate(createdAt)}
              {reason ? `: ${reason}` : ""}
            </p>
          ))}
          {item.delivery && needsSending(item) ? <DueDay className="text-sm font-semibold" sendBy={item.delivery.sendBy} /> : null}
          <p className="mt-1.5">
            <StatusText label={describeStep(item)} status={item.sellerFulfillmentStatus} />
          </p>
          {item.left.totalCents || needsSending(item) ? (
            <button className="link mt-1 py-1 text-sm" onClick={onRefund} type="button">
              {needsSending(item) ? "Cancel or give money back" : "Give money back"}
              <span className="sr-only"> for {item.productTitle}</span>
            </button>
          ) : null}
        </div>
      </div>
      {item.shippingAddress ? <SendTo address={item.shippingAddress} name={item.buyer.fullName} /> : null}
      {isClosed(item) ? null : (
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
              {editableStatusOptions.map((option) => (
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
      )}
    </li>
  );
}

/** The step an order is at, and the day it got there. */
function describeStep({ deliveredAt, sellerFulfillmentStatus: status, sentAt }: SellerOrderItem) {
  if (status === "SHIPPED") return sentAt ? `Sent ${formatDate(sentAt)}` : "Sent";
  if (status === "DELIVERED" && deliveredAt) return `Delivered ${formatDate(deliveredAt)}`;

  return undefined;
}

/** What goes on the parcel, and the number the courier can call. */
function SendTo({ address, name }: { address: DeliveryAddress; name: string }) {
  // "+44 (0)20" is called as +4420.
  const number = address.phone?.replace(/(\+.*)\(0\)/, "$1").replace(/[^+\d]/g, "");

  return (
    <address className="break-words pl-[88px] not-italic xl:pl-0">
      <p className="text-sm text-muted">Send to</p>
      <p>{name}</p>
      {addressLines(address).map((line, index) => (
        <p key={index}>{line}</p>
      ))}
      {number ? (
        <a className="link inline-block" href={`tel:${number}`}>
          {address.phone}
        </a>
      ) : null}
    </address>
  );
}
