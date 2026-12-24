"use client";

import { ReactNode, useState } from "react";
import { OrderItem, OrderView } from "@/components/orders/order-view";
import { HOW_LONG_BANKS_TAKE } from "@/components/orders/refund-list";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { formatMoney, messageFrom } from "@/lib/format";
import { BuyerOrderDetail, Cancellable, cancelOrder, getOrder, OrderAccess } from "@/lib/orders";

/** An order for the person who bought it, who can cancel whatever a stall hasn't sent yet. */
export function BuyerOrder({
  access,
  onChange,
  order,
  renderBelowItem
}: {
  access: OrderAccess;
  onChange: (order: BuyerOrderDetail) => void;
  order: BuyerOrderDetail;
  renderBelowItem?: (item: OrderItem) => ReactNode;
}) {
  const [cancelling, setCancelling] = useState<Cancellable | null>(null);
  const [news, setNews] = useState<{ text: string; tone: "good" | "problem" } | null>(null);
  const { currency } = order.totals;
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
  }

  const cancel = (offer: Cancellable) => change(cancelOrder(access, offer), offer.amountCents ? `Cancelled. You get ${formatMoney(offer.amountCents, currency)} back.` : "Cancelled.");

  return (
    <>
      <OrderView
        order={order}
        renderBelowItem={renderBelowItem}
        renderParcelAction={(items) => {
          const offer = order.cancellable.find(({ itemIds }) => items.some(({ id }) => itemIds.includes(id)));

          return offer ? (
            <button className="link py-1 text-sm" onClick={() => setCancelling(offer)} type="button">
              {cancelsAll(offer) ? "Cancel order" : <>Cancel<span className="sr-only"> what {items[0].store.name} hasn’t sent</span></>}
            </button>
          ) : null;
        }}
      >
        {news ? (
          <Notice className="mt-6" tone={news.tone}>
            {news.text}
          </Notice>
        ) : null}
      </OrderView>
      {cancelling ? <CancelDialog offer={cancelling} onCancel={cancel} onClose={() => setCancelling(null)} order={order} /> : null}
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
