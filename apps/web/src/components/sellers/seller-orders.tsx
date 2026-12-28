"use client";

import { ReactNode, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { WriteTo } from "@/components/chats/write-to";
import { GiveBackDialog } from "@/components/orders/give-back-dialog";
import { DueDay } from "@/components/sellers/due-day";
import { type ParcelDraft, ParcelForm, savedDraft } from "@/components/sellers/parcel-form";
import { useStallOrders } from "@/components/sellers/use-stall-orders";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { addressLines, type DeliveryAddress } from "@/lib/addresses";
import { ApiError } from "@/lib/api";
import { stallChats, writeToBuyer } from "@/lib/chats";
import { formatDate, formatMoney, messageFrom } from "@/lib/format";
import { giveBackAsSeller, type GiveBackChoice } from "@/lib/refunds";
import { isOpen } from "@/lib/returns";
import { groupByOrder, groupByParcel, needsSending, type ParcelInput, type SellerFulfillmentStatus, type SellerOrderItem, updateParcel } from "@/lib/seller-orders";

const PACKING_SLIPS = "/dashboard/seller/orders/packing-slips";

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

type Drafts = Partial<Record<string, ParcelDraft>>;

function findDraft(drafts: Drafts, parcel: SellerOrderItem[]) {
  const draft = parcel.map(({ id }) => drafts[id]).find(Boolean);

  // When everything that the seller chose is gone, the number they typed isn't about what is left.
  return draft?.things.length && !parcel.some(({ id }) => draft.things.includes(id)) ? undefined : draft;
}

const withDraft = (drafts: Drafts, parcel: SellerOrderItem[], draft: ParcelDraft | undefined): Drafts => ({ ...drafts, ...Object.fromEntries(parcel.map(({ id }) => [id, draft])) });

export function SellerOrders() {
  const { accessToken } = useAuth();
  const { error: loadError, isLoading, orders, refresh, returns, showSaved } = useStallOrders();
  const [status, setStatus] = useState<SellerFulfillmentStatus | "">("");
  /** What a seller typed and hasn't saved. Everything in a parcel has it, so it stays with the rest when one of them is cancelled. */
  const [drafts, setDrafts] = useState<Drafts>({});
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const items = orders?.items ?? [];
  const shown = groupByOrder(items).filter((ordered) => !status || ordered.some(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus === status));
  const isListed = Boolean(orders);

  useEffect(() => {
    // The page for today links to one order, which is only here once the list is.
    const row = isListed ? document.getElementById(window.location.hash.slice(1)) : null;

    if (row) {
      row.tabIndex = -1;
      row.focus();
    }
  }, [isListed]);

  async function save(parcel: SellerOrderItem[], input: ParcelInput, draft: ParcelDraft) {
    if (!accessToken || pendingId) {
      return;
    }

    const [first] = parcel;
    setPendingId(first.id);
    setError("");
    setSuccess("");

    try {
      const { items: saved } = await updateParcel(accessToken, first.order.id, input);
      showSaved(saved);
      setDrafts((current) => {
        const latest = findDraft(current, parcel);

        // What someone typed while it was being saved isn't saved yet. After a parcel was divided, it would be about something else.
        return latest && latest !== draft && latest.things.length >= parcel.length ? current : withDraft(current, parcel, undefined);
      });
      setSuccess(input.status === "SHIPPED" ? `Saved. The buyer of ${first.order.orderNumber} gets an email with the tracking number.` : `Saved. The buyer can see the change in ${first.order.orderNumber}.`);
      void refresh();
    } catch (caughtError) {
      setError(messageFrom(caughtError, "We couldn’t save that. Please try again."));
      if (hasChanged(caughtError)) void refresh();
    } finally {
      setPendingId(null);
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
  const waiting = refunding && returns?.returns.find((one) => one.orderId === refunding.order.id && isOpen(one));
  const findOrder = ({ order }: SellerOrderItem) => items.filter((other) => other.order.id === order.id);

  return (
    <>
      <PageHead
        actions={
          groupByOrder(items.filter(needsSending)).length > 1 ? (
            <Link className="btn btn-outline btn-small" href={PACKING_SLIPS}>
              Print all packing slips
            </Link>
          ) : null
        }
        title="Orders"
      />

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
          {shown.map((ordered) => (
            <OrderRow items={ordered} key={ordered[0].order.id}>
              {groupByParcel(ordered).map((parcel) => {
                const [{ id }] = parcel;
                const draft = findDraft(drafts, parcel) ?? savedDraft(parcel, orders.couriers);

                return (
                  <Parcel hasOthers={ordered.length > 1} items={parcel} key={id} onRefund={setRefundingId}>
                    {isClosed(parcel[0]) ? null : (
                      <ParcelForm
                        couriers={orders.couriers}
                        draft={draft}
                        isPending={pendingId === id}
                        items={parcel}
                        onDraftChange={(changed) => setDrafts((current) => withDraft(current, parcel, changed))}
                        onSave={(input) => void save(parcel, input, draft)}
                      />
                    )}
                  </Parcel>
                );
              })}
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
          answerFirst={waiting && { href: "/dashboard/seller/returns", one: waiting }}
          currency={refunding.payment?.currency ?? "USD"}
          left={refunding.left}
          onClose={() => setRefundingId(null)}
          onGiveBack={(choice) => giveBack(refunding, choice)}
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

/** One order, with a way to print its slip and to write to the buyer. Its parcels go inside. */
function OrderRow({ children, items }: { children: ReactNode; items: SellerOrderItem[] }) {
  const { accessToken } = useAuth();
  const [{ buyer, chatId, delivery, discount, order, payment, refunds }] = items;
  const inMoney = (cents: number) => formatMoney(cents, payment?.currency ?? "USD");
  /** Until it has arrived. */
  const address = items.find(({ shippingAddress }) => shippingAddress)?.shippingAddress;

  return (
    <li className="border-t border-line py-6 first:border-t-0 focus:bg-linen focus:ring-[10px] focus:ring-linen" id={order.id}>
      <div className="grid gap-x-8 gap-y-4 xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="min-w-0">
          <h2 className="break-words font-sans text-lg font-semibold tracking-normal">{order.orderNumber}</h2>
          <p className="break-words text-muted">
            {buyer.fullName}, paid {formatDate(order.placedAt)}, {inMoney(items.reduce((total, { totalCents }) => total + totalCents, 0))}
          </p>
          {delivery ? <p className="text-sm text-muted">Delivery for the whole order: {delivery.priceCents ? inMoney(delivery.priceCents) : "free"}</p> : null}
          {discount ? (
            <p className="text-sm text-muted">
              Your code {discount.code} took {inMoney(discount.cents)} off this order
            </p>
          ) : null}
          {refunds.map(({ amountCents, createdAt, decidedBy, id, reason }) => (
            <p className="break-words text-sm text-muted" key={id}>
              {{ ADMIN: "Velabro gave", BUYER: "The buyer cancelled and got", SELLER: "You gave" }[decidedBy]} {inMoney(amountCents)} back for this order on {formatDate(createdAt)}
              {reason ? `: ${reason}` : ""}
            </p>
          ))}
          {delivery && items.some(needsSending) ? <DueDay className="mt-1 font-semibold" sendBy={delivery.sendBy} /> : null}
          <div className="mt-1 flex flex-wrap gap-x-6">
            {address ? (
              <Link className="link py-1 text-sm" href={`${PACKING_SLIPS}?order=${order.id}`}>
                Packing slip<span className="sr-only"> for {order.orderNumber}</span>
              </Link>
            ) : null}
            <WriteTo
              access={stallChats(accessToken)}
              chatId={chatId}
              name={buyer.fullName}
              onSend={(text) => writeToBuyer(accessToken!, order.id, text)}
              title={`Write to ${buyer.fullName} about ${order.orderNumber}`}
            >
              Message the buyer<span className="sr-only"> of {order.orderNumber}</span>
            </WriteTo>
          </div>
        </div>
        {address ? <SendTo address={address} name={buyer.fullName} /> : null}
      </div>
      {children}
    </li>
  );
}

const nameOf = ({ optionLabel, productTitle }: SellerOrderItem) => (optionLabel ? `${productTitle} (${optionLabel})` : productTitle);

/** Everything that was paid for something cancelled has usually gone back already. */
function canGiveBack(item: SellerOrderItem) {
  if (item.sellerFulfillmentStatus === "CANCELLED") {
    return item.left.items.some(({ amountCents, itemId }) => itemId === item.id && amountCents > 0);
  }

  return item.left.totalCents > 0 || needsSending(item);
}

/** What goes together, or went, with the form that moves all of it. */
function Parcel({ children, hasOthers, items, onRefund }: { children: ReactNode; hasOthers: boolean; items: SellerOrderItem[]; onRefund: (itemId: string) => void }) {
  const [first] = items;
  // Some of it can be further than the rest while it is still at the stall.
  const isPaid = items.some(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus === "PAID");

  return (
    <div
      aria-label={`Parcel with ${items.map(nameOf).join(", ")}`}
      className="mt-5 grid gap-x-8 gap-y-4 xl:grid-cols-[minmax(0,1fr)_440px]"
      role="group"
    >
      <div className="grid min-w-0 content-start gap-4">
        <p>
          <StatusText label={describeStep(first)} status={isPaid ? "PAID" : first.sellerFulfillmentStatus} />
        </p>
        {items.map((item) => (
          <div className="flex min-w-0 gap-4" key={item.id}>
            <Photo alt="" className="h-[72px] w-[72px] flex-none" src={item.productImage} />
            <div className="min-w-0">
              <h3 className="break-words font-sans text-base font-medium tracking-normal">
                <Link className="py-1 underline-offset-4 hover:underline" href={`/products/${item.product.slug}`}>
                  {item.productTitle}
                </Link>
                {item.quantity > 1 ? ` × ${item.quantity}` : ""}
              </h3>
              {item.optionLabel ? <p className="break-words font-semibold">{item.optionLabel}</p> : null}
              {hasOthers ? <p className="text-sm text-muted">{formatMoney(item.totalCents, item.payment?.currency ?? "USD")}</p> : null}
              {canGiveBack(item) ? (
                <button className="link py-1 text-sm" onClick={() => onRefund(item.id)} type="button">
                  {needsSending(item) ? "Cancel or give money back" : "Give money back"}
                  <span className="sr-only"> for {nameOf(item)}</span>
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      {children}
    </div>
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
    <address className="break-words not-italic">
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
