"use client";

import Link from "@/components/ui/link";
import { type ReactNode, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { WriteTo } from "@/components/chats/write-to";
import { DueDay } from "@/components/sellers/due-day";
import { GiveBackDialog } from "@/components/orders/give-back-dialog";
import { type ParcelDraft, ParcelForm, readDraft, savedDraft } from "@/components/sellers/parcel-form";
import { useStallOrders } from "@/components/sellers/use-stall-orders";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { addressLines, type DeliveryAddress } from "@/lib/addresses";
import { ApiError } from "@/lib/api";
import { stallChats, writeToBuyer } from "@/lib/chats";
import { formatDate, formatMoney, messageFrom } from "@/lib/format";
import { giveBackAsSeller, type GiveBackChoice } from "@/lib/refunds";
import { isOpen } from "@/lib/returns";
import {
  needsSending,
  SellerFulfillmentStatus,
  SellerOrderItem,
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

const isClosed = ({ sellerFulfillmentStatus: status }: SellerOrderItem) => status === "CANCELLED" || status === "REFUNDED";

/** The buyer, the seller or an administrator was first. */
const hasChanged = (error: unknown): error is ApiError => error instanceof ApiError && error.status === 409;

export function SellerOrders() {
  const { accessToken } = useAuth();
  const { error: loadError, isLoading, orders, refresh, returns, showSaved } = useStallOrders();
  const [status, setStatus] = useState<SellerFulfillmentStatus | "">("");
  const [drafts, setDrafts] = useState<Record<string, ParcelDraft>>({});
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const items = orders?.items ?? [];
  const shown = status ? items.filter(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus === status) : items;
  const isListed = Boolean(orders);

  useEffect(() => {
    // The page for today links to one order, which is only here once the list is.
    const row = isListed ? document.getElementById(window.location.hash.slice(1)) : null;

    if (row) {
      row.tabIndex = -1;
      row.focus();
    }
  }, [isListed]);

  async function saveFulfillment(item: SellerOrderItem, draft: ParcelDraft) {
    if (!accessToken || pendingItemId) {
      return;
    }

    setPendingItemId(item.id);
    setError("");
    setSuccess("");

    try {
      const saved = await updateSellerOrderFulfillment(accessToken, item.id, readDraft(draft));
      showSaved(saved);
      setDrafts((current) => {
        const { [item.id]: latest, ...others } = current;

        // What someone typed while it was being saved isn't saved yet.
        return latest === draft ? others : current;
      });
      setSuccess(`Saved. The buyer can see the change to ${item.productTitle}.`);
      void refresh();
    } catch (caughtError) {
      setError(messageFrom(caughtError, "We couldn’t save that. Please try again."));
      if (hasChanged(caughtError)) void refresh();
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
      void refresh();
      return;
    }

    const cents = choice.items.reduce((total, { amountCents }) => total + amountCents, choice.deliveryCents);

    setRefundingId(null);
    void refresh();
    setSuccess(cents ? `The buyer of ${item.order.orderNumber} gets ${formatMoney(cents, item.payment?.currency ?? "USD")} back.` : `Cancelled in ${item.order.orderNumber}.`);
  }

  const refunding = items.find(({ id }) => id === refundingId);
  const findOrder = ({ order }: SellerOrderItem) => items.filter((other) => other.order.id === order.id);
  const findSentWith = (item: SellerOrderItem) => findOrder(item).find(({ id, sellerFulfillmentStatus }) => id !== item.id && sellerFulfillmentStatus === "SHIPPED");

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
          {loadError ? (
            <button className="link" onClick={() => void refresh()} type="button">
              Try again
            </button>
          ) : null}
        </Notice>
      ) : null}
      {success ? (
        <Notice className="mt-6" tone="good">
          {success}
        </Notice>
      ) : null}

      {isLoading && !orders ? <Loading>Loading your orders...</Loading> : null}
      {orders && shown.length ? (
        <ul aria-busy={isLoading} className="border-b border-line">
          {shown.map((item) => (
            <OrderRow item={item} key={item.id} onRefund={() => setRefundingId(item.id)}>
              {isClosed(item) ? null : (
                <ParcelForm
                  couriers={orders.couriers}
                  draft={drafts[item.id] ?? savedDraft(item, orders.couriers)}
                  isPending={pendingItemId === item.id}
                  item={item}
                  onDraftChange={(draft) => setDrafts((current) => ({ ...current, [item.id]: draft }))}
                  onSave={(draft) => void saveFulfillment(item, draft)}
                  sentAlready={findSentWith(item)}
                />
              )}
            </OrderRow>
          ))}
        </ul>
      ) : orders ? (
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

function OrderRow({ children, item, onRefund }: { children: ReactNode; item: SellerOrderItem; onRefund: () => void }) {
  const { accessToken } = useAuth();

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
          <div className="mt-1 flex flex-wrap gap-x-6">
            <WriteTo
              access={stallChats(accessToken)}
              chatId={item.chatId}
              name={item.buyer.fullName}
              onSend={(text) => writeToBuyer(accessToken!, item.order.id, text)}
              title={`Write to ${item.buyer.fullName} about ${item.order.orderNumber}`}
            >
              Message the buyer<span className="sr-only"> of {item.productTitle}</span>
            </WriteTo>
            {item.left.totalCents || needsSending(item) ? (
              <button className="link py-1 text-sm" onClick={onRefund} type="button">
                {needsSending(item) ? "Cancel or give money back" : "Give money back"}
                <span className="sr-only"> for {item.productTitle}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {item.shippingAddress ? <SendTo address={item.shippingAddress} name={item.buyer.fullName} /> : null}
      {children}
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
