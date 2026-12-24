"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { DueDay } from "@/components/sellers/due-day";
import { needsSending, useSeller } from "@/components/sellers/seller-shell";
import { Field } from "@/components/ui/field";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { addressLines, type DeliveryAddress } from "@/lib/addresses";
import { formatDate, formatMoney, messageFrom } from "@/lib/format";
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
  { label: "Delivered", value: "DELIVERED" },
  { label: "Cancelled", value: "CANCELLED" }
];

type FulfillmentDraft = {
  status: SellerFulfillmentStatus;
  trackingNumber: string;
};

export function SellerOrders() {
  const { accessToken } = useAuth();
  const { refresh } = useSeller();
  const [status, setStatus] = useState<SellerFulfillmentStatus | "">("");
  const [orders, setOrders] = useState<SellerOrdersResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, FulfillmentDraft>>({});
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [reloads, setReloads] = useState(0);
  const reload = () => setReloads((count) => count + 1);

  const setOrderResponse = useCallback((response: SellerOrdersResponse) => {
    setOrders(response);
    setDrafts((current) => {
      const next: Record<string, FulfillmentDraft> = {};

      for (const item of response.items) {
        next[item.id] = current[item.id] ?? {
          status: editableStatusOptions.some((option) => option.value === item.sellerFulfillmentStatus)
            ? item.sellerFulfillmentStatus
            : "PAID",
          trackingNumber: item.trackingNumber ?? "",
        };
      }

      return next;
    });
  }, []);

  useEffect(() => {
    // Someone can switch tabs before an answer arrives, so ignore the late one.
    let isCurrent = true;

    async function load(token: string) {
      setIsLoading(true);
      setError("");

      try {
        const next = await getSellerOrders(token, status || undefined);
        if (isCurrent) setOrderResponse(next);
      } catch (caughtError) {
        if (isCurrent) setError(messageFrom(caughtError, "We couldn’t load your orders. Please try again."));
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
  }, [accessToken, reloads, setOrderResponse, status]);

  function updateDraft(itemId: string, patch: Partial<FulfillmentDraft>) {
    setDrafts((current) => ({
      ...current,
      [itemId]: {
        ...current[itemId],
        ...patch,
      },
    }));
  }

  async function saveFulfillment(item: SellerOrderItem) {
    if (!accessToken || pendingItemId) {
      return;
    }

    const draft = drafts[item.id];

    if (!draft) {
      return;
    }

    if (draft.status === "SHIPPED" && !draft.trackingNumber.trim()) {
      setError("Add the tracking number first, so the buyer can follow the parcel.");
      return;
    }

    setPendingItemId(item.id);
    setError("");
    setSuccess("");

    try {
      await updateSellerOrderFulfillment(accessToken, item.id, {
        status: draft.status,
        trackingNumber: draft.trackingNumber,
      });
      setSuccess(`Saved. The buyer can see the change to ${item.productTitle}.`);
      void refresh();
      reload();
    } catch (caughtError) {
      setError(messageFrom(caughtError, "We couldn’t save that. Please try again."));
    } finally {
      setPendingItemId(null);
    }
  }

  return (
    <>
      <PageHead title="Orders" />

      <div className="-mx-4 mt-5 flex gap-7 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        {statusOptions.map((option) => (
          <button
            aria-pressed={status === option.value}
            className="h-12 flex-none border-b-[3px] border-transparent pt-[3px] font-medium aria-pressed:border-green focus-visible:-outline-offset-2"
            key={option.label}
            onClick={() => setStatus(option.value)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>

      {error ? (
        <Notice className="mt-6">
          {error}{" "}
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
              draft={drafts[item.id]}
              isPending={pendingItemId === item.id}
              item={item}
              key={item.id}
              onDraftChange={(patch) => updateDraft(item.id, patch)}
              onSave={() => void saveFulfillment(item)}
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
    </>
  );
}

function OrderRow({
  draft,
  isPending,
  item,
  onDraftChange,
  onSave
}: {
  draft?: FulfillmentDraft;
  isPending: boolean;
  item: SellerOrderItem;
  onDraftChange: (patch: Partial<FulfillmentDraft>) => void;
  onSave: () => void;
}) {
  const hasChanges = Boolean(
    draft && (draft.status !== item.sellerFulfillmentStatus || draft.trackingNumber.trim() !== (item.trackingNumber ?? ""))
  );

  return (
    <li className="grid gap-x-8 gap-y-4 border-t border-line py-5 first:border-t-0 xl:grid-cols-[minmax(0,1fr)_minmax(0,200px)_440px]">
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
          {needsSending(item) ? <DueDay className="text-sm font-semibold" item={item} /> : null}
          <p className="mt-1.5">
            <StatusText label={item.sellerFulfillmentStatus === "SHIPPED" ? "Sent" : undefined} status={item.sellerFulfillmentStatus} />
          </p>
        </div>
      </div>
      {item.shippingAddress ? <SendTo address={item.shippingAddress} name={item.buyer.fullName} /> : null}
      <form
        className="grid grid-cols-2 items-end gap-3 self-start sm:grid-cols-[170px_minmax(0,1fr)_84px] xl:col-start-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <Field label="Status">
          <select
            className="field h-11"
            onChange={(event) => onDraftChange({ status: event.target.value as SellerFulfillmentStatus })}
            value={draft?.status ?? item.sellerFulfillmentStatus}
          >
            {editableStatusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tracking number">
          <input
            className="field h-11"
            onChange={(event) => onDraftChange({ trackingNumber: event.target.value })}
            value={draft?.trackingNumber ?? item.trackingNumber ?? ""}
          />
        </Field>
        <button className="btn col-span-2 h-11 px-4 sm:col-span-1" disabled={!hasChanges || isPending} type="submit">
          {isPending ? "Saving" : "Save"}
        </button>
      </form>
    </li>
  );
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
