"use client";

import { useState } from "react";
import { WriteTo } from "@/components/chats/write-to";
import { BuyAgain } from "@/components/orders/buy-again";
import { BuyerReturns } from "@/components/orders/buyer-returns";
import { OrderItem, OrderView } from "@/components/orders/order-view";
import { HOW_LONG_BANKS_TAKE } from "@/components/orders/refund-list";
import { ReturnDialog } from "@/components/orders/return-dialog";
import { YourReview } from "@/components/reviews/your-review";
import { Dialog } from "@/components/ui/dialog";
import Link from "@/components/ui/link";
import { Notice } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { chatsWithOrder, writeAboutOrder } from "@/lib/chats";
import { formatDays, formatMoney, messageFrom } from "@/lib/format";
import { BuyerOrderDetail, Cancellable, cancelOrder, getOrder, OrderAccess, wasPaid } from "@/lib/orders";
import { addReturnPhoto, askForReturn, isMissing, isStillMissing, ReturnReason } from "@/lib/returns";

/** An order for the person who bought it, who can cancel whatever a stall hasn't sent yet, return or review what it has, and say what never came. */
export function BuyerOrder({ access, onChange, order }: { access: OrderAccess; onChange: (order: BuyerOrderDetail) => void; order: BuyerOrderDetail }) {
  const [cancelling, setCancelling] = useState<Cancellable | null>(null);
  const [returning, setReturning] = useState<{ items: OrderItem[]; reason?: ReturnReason } | null>(null);
  const [news, setNews] = useState<{ text: string; tone: "good" | "problem" } | null>(null);
  const { currency } = order.totals;
  const nameOf = (storeId: string) => order.items.find(({ store }) => store.id === storeId)!.store.name;
  const returnableOf = ([{ store }]: OrderItem[]) => order.returnable.find(({ storeId }) => storeId === store.id);
  const offerToReturn = returning && returnableOf(returning.items);
  const cancelsAll = (offer: Cancellable) => offer.itemIds.length === order.items.length;

  /** Closes the dialog and shows how things are now, also when the stall was first. */
  async function change(request: Promise<BuyerOrderDetail>, text: string) {
    setNews(null);

    try {
      onChange(await request);
      setNews({ text, tone: "good" });
    } catch (caught) {
      if (!(caught instanceof ApiError) || caught.status !== 409) {
        throw caught;
      }

      setNews({ text: caught.message, tone: "problem" });
      await getOrder(access).then(onChange, () => undefined);
    }

    setCancelling(null);
    setReturning(null);
  }

  /** Cancels what the stall still has, or gives something back that it sent. */
  function changeParcel(items: OrderItem[]) {
    const offer = order.cancellable.find(({ itemIds }) => items.some(({ id }) => itemIds.includes(id)));

    if (offer) {
      return (
        <button className="link py-1 text-sm" onClick={() => setCancelling(offer)} type="button">
          {cancelsAll(offer) ? "Cancel order" : <>Cancel<span className="sr-only"> what {items[0].store.name} hasn’t sent</span></>}
        </button>
      );
    }

    const returnable = returnableOf(items)?.items.filter(({ itemId }) => items.some(({ id }) => id === itemId)) ?? [];
    const until = returnable.flatMap((item) => item.until ?? []).sort()[0];
    const isLate = items[0].sellerFulfillmentStatus === "SHIPPED" && returnable.some(({ canBeMissing }) => canBeMissing);

    return returnable.length ? (
      <>
        {isLate ? (
          <button className="link py-1 text-sm" onClick={() => setReturning({ items, reason: "NOT_ARRIVED" })} type="button">
            It hasn’t arrived<span className="sr-only"> from {items[0].store.name}</span>
          </button>
        ) : null}
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <button className="link py-1" onClick={() => setReturning({ items })} type="button">
            Return something<span className="sr-only"> to {items[0].store.name}</span>
          </button>
          {until ? <span className="text-muted">until {formatDays(until, until)}</span> : null}
        </p>
      </>
    ) : null;
  }

  const cancel = (offer: Cancellable) => change(cancelOrder(access, offer), offer.amountCents ? `Cancelled. You get ${formatMoney(offer.amountCents, currency)} back.` : "Cancelled.");

  return (
    <>
      <OrderView
        actions={
          <div className="flex flex-wrap items-start gap-3">
            {wasPaid(order) ? (
              <Link className="btn btn-outline" href={`${access.page}/receipt`}>
                Receipt
              </Link>
            ) : null}
            <BuyAgain items={order.items} order={access.key} />
          </div>
        }
        // The stall may say that everything is there.
        heading={order.returns.some(isStillMissing) ? "Something hasn’t arrived" : undefined}
        order={order}
        renderBelowItem={(item) => <YourReview access={access} item={item} onChange={change} order={order} />}
        renderParcelAction={(items) => {
          const [{ store }] = items;

          return (
            <>
              {changeParcel(items)}
              <WriteTo
                access={chatsWithOrder(access)}
                chatId={order.chats.find(({ storeId }) => storeId === store.id)?.id}
                name={store.name}
                onSend={(text) => writeAboutOrder(access, store.id, text)}
                title={`Write to ${store.name} about this order`}
              >
                Message<span className="sr-only"> {store.name}</span>
              </WriteTo>
            </>
          );
        }}
      >
        {news ? (
          <Notice className="mt-6" tone={news.tone}>
            {news.text}
          </Notice>
        ) : null}
        <BuyerReturns access={access} onChange={change} order={order} />
      </OrderView>
      {cancelling ? <CancelDialog offer={cancelling} onCancel={cancel} onClose={() => setCancelling(null)} order={order} /> : null}
      {returning && offerToReturn ? (
        <ReturnDialog
          offer={offerToReturn}
          onAsk={(wish) => change(askForReturn(access, wish), `We asked ${nameOf(wish.storeId)}${isMissing(wish) ? " where it is" : ""}. You get an email when they answer.`)}
          onClose={() => setReturning(null)}
          order={order}
          startReason={returning.reason}
          startWith={returning.items.map(({ id }) => id)}
          upload={(file) => addReturnPhoto(access, file)}
        />
      ) : null}
    </>
  );
}

function CancelDialog({ offer, onCancel, onClose, order }: { offer: Cancellable; onCancel: (offer: Cancellable) => Promise<void>; onClose: () => void; order: BuyerOrderDetail }) {
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const fromStall = order.items.filter(({ store }) => store.id === offer.storeId);
  const items = fromStall.filter(({ id }) => offer.itemIds.includes(id));
  const paidDelivery = order.deliveries.find(({ storeId }) => storeId === offer.storeId)?.priceCents;
  const hasSent = fromStall.some(({ sellerFulfillmentStatus: status }) => status === "SHIPPED" || status === "DELIVERED" || status === "REFUNDED");

  async function submit() {
    setIsSaving(true);
    setError("");

    try {
      await onCancel(offer);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t cancel it. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={`Cancel your order from ${fromStall[0].store.name}?`}>
      <ul className="mt-4 border-b border-line">
        {items.map(({ id, optionLabel, productTitle, quantity }) => (
          <li className="break-words border-t border-line py-2.5" key={id}>
            {quantity} × {productTitle}
            {optionLabel ? <span className="block text-sm text-muted">{optionLabel}</span> : null}
          </li>
        ))}
      </ul>
      {offer.amountCents ? (
        <p className="mt-5">
          You get <strong className="font-semibold">{formatMoney(offer.amountCents, order.totals.currency)}</strong> back, the same way you paid. {HOW_LONG_BANKS_TAKE}
        </p>
      ) : (
        <p className="mt-5">You paid nothing for this, so there’s no money to give back.</p>
      )}
      {hasSent && paidDelivery ? <p className="mt-3 text-muted">The delivery isn’t in it, because the stall has already sent the rest.</p> : null}
      {error ? <Notice className="mt-5">{error}</Notice> : null}
      <div className="mt-6 flex flex-wrap items-center gap-6">
        <button className="btn" disabled={isSaving} onClick={() => void submit()} type="button">
          {isSaving ? "Cancelling..." : "Yes, cancel it"}
        </button>
        <button className="link" disabled={isSaving} onClick={onClose} type="button">
          Keep it
        </button>
      </div>
    </Dialog>
  );
}
