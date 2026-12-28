"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { DisputeMessages } from "@/components/admin/dispute-messages";
import { useAuth } from "@/components/auth/auth-provider";
import { GiveBackDialog } from "@/components/orders/give-back-dialog";
import { OrderView } from "@/components/orders/order-view";
import { StaffReturn } from "@/components/orders/staff-return";
import Link from "@/components/ui/link";
import { Empty, Loading, Notice } from "@/components/ui/states";
import { statusLabel } from "@/components/ui/status";
import { AdminOrder as Order, getAdminOrder } from "@/lib/admin-orders";
import { ApiError } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { giveBackAsAdmin, GiveBackChoice, Refund, settleRefund } from "@/lib/refunds";
import { answerReturn, isOpen, nameReturns } from "@/lib/returns";

const ways = {
  AGAIN: { action: "Send it again", text: "We ask Stripe to send it once more. That helps when the bank had a problem that is over by now." },
  ANOTHER_WAY: { action: "The buyer has it", text: "Only say so when you have paid the buyer yourself, for example with a bank transfer, and Stripe shows that this refund didn’t get through. We won’t send this money any more." }
};

export function AdminOrder({ orderId }: { orderId: string }) {
  const { accessToken, user } = useAuth();
  const { refresh } = useAdmin();
  const [order, setOrder] = useState<Order | null>(null);
  const [problem, setProblem] = useState<"" | "unknown" | "unreachable">("");
  const [givingBackTo, setGivingBackTo] = useState<string | null>(null);
  const [settling, setSettling] = useState<{ how: keyof typeof ways; refund: Refund } | null>(null);
  const [news, setNews] = useState<{ text: string; tone: "good" | "problem" } | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setProblem("");

    try {
      setOrder(await getAdminOrder(accessToken, orderId));
    } catch (caught) {
      setProblem(caught instanceof ApiError && (caught.status === 404 || caught.status === 400) ? "unknown" : "unreachable");
    }
  }, [accessToken, orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const isLoaded = Boolean(order);

  useEffect(() => {
    // The list of what waits leads to the returns, which are only here once the order is.
    const part = isLoaded ? document.getElementById(window.location.hash.slice(1)) : null;

    if (part) {
      part.tabIndex = -1;
      part.focus();
    }
  }, [isLoaded]);

  /** Closes the dialog and shows how things are now, also when the answer was that they had changed. */
  async function change(request: Promise<void>, text: string) {
    setNews(null);

    try {
      await request;
      setNews({ text, tone: "good" });
    } catch (caught) {
      if (!(caught instanceof ApiError) || caught.status !== 409) {
        throw caught;
      }

      setNews({ text: caught.message, tone: "problem" });
    }

    await Promise.all([load(), refresh()]);
    setGivingBackTo(null);
    setSettling(null);
  }

  function giveBack(storeId: string, choice: GiveBackChoice) {
    const cents = choice.items.reduce((total, { amountCents }) => total + amountCents, choice.deliveryCents);

    return change(giveBackAsAdmin(accessToken!, orderId, storeId, choice), cents ? `The buyer gets ${formatMoney(cents, order!.totals.currency)} back.` : "Cancelled.");
  }

  function settle() {
    const { how, refund } = settling!;

    return change(settleRefund(accessToken!, orderId, refund.id, how), how === "AGAIN" ? "We asked Stripe to send it again." : "Saved. The buyer has this money.");
  }

  if (!order) {
    return problem ? (
      <Empty
        action={
          <>
            {problem === "unreachable" ? (
              <button className="btn" onClick={() => void load()} type="button">
                Try again
              </button>
            ) : null}
            <Link className="link" href="/dashboard/admin/orders">
              See every order
            </Link>
          </>
        }
        isPage
        title={problem === "unknown" ? "We couldn’t find that order" : "We couldn’t load that order"}
      >
        {problem === "unknown" ? "Check the link, or find it in the list." : "Check your connection, wait a minute, then try again."}
      </Empty>
    ) : (
      <Loading>Loading the order...</Loading>
    );
  }

  const part = order.parts.find(({ store }) => store.id === givingBackTo);
  const waiting = order.returns.find((one) => one.storeId === givingBackTo && isOpen(one));
  const thingsFrom = (storeId: string) =>
    order.items
      .filter(({ store }) => store.id === storeId)
      .map(({ id, optionLabel, productTitle, quantity, sellerFulfillmentStatus }) => ({
        id,
        name: quantity > 1 ? `${productTitle} × ${quantity}` : productTitle,
        optionLabel,
        productTitle,
        status: sellerFulfillmentStatus
      }));

  return (
    <>
      <Link className="mb-2 inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href="/dashboard/admin/orders">
        Orders
      </Link>
      <OrderView
        heading={`${statusLabel(order.status)}, for ${order.buyer.fullName}`}
        order={order}
        renderParcelAction={([{ store }]) =>
          user?.role === "ADMIN" && order.parts.some(({ left, store: { id } }) => id === store.id && (left.totalCents || order.cancellable.some(({ storeId }) => storeId === id))) ? (
            <button className="link py-1 text-sm" onClick={() => setGivingBackTo(store.id)} type="button">
              Give money back<span className="sr-only"> for {store.name}</span>
            </button>
          ) : null
        }
        renderRefundAction={(refund) =>
          order.stuckRefundIds.includes(refund.id) ? (
            <p className="mt-1.5 flex flex-wrap gap-x-5 text-sm">
              {/* We keep trying the others by ourselves. */}
              {(refund.status === "FAILED" ? (["AGAIN", "ANOTHER_WAY"] as const) : (["ANOTHER_WAY"] as const)).map((how) => (
                <button className="link py-1" key={how} onClick={() => setSettling({ how, refund })} type="button">
                  {ways[how].action}
                </button>
              ))}
            </p>
          ) : null
        }
        viewer="admin"
      >
        <p className="break-words text-muted">
          {order.buyer.email ? (
            <a className="link" href={`mailto:${order.buyer.email}`}>
              {order.buyer.email}
            </a>
          ) : (
            "The buyer closed their account, so we don’t have their name or email address any more."
          )}
          {order.buyer.id ? null : ", bought without an account"}
        </p>
        {problem ? <Notice className="mt-6">We couldn’t load the newest version of this order. Reload the page before you decide something.</Notice> : null}
        {news ? (
          <Notice className="mt-6" tone={news.tone}>
            {news.text}
          </Notice>
        ) : null}
        {order.returns.length ? (
          <section aria-labelledby="returns" className="mt-7">
            <h2 className="text-2xl" id="returns">
              {nameReturns(order.returns)}
            </h2>
            <div className="mt-3 grid gap-5">
              {order.returns.map((one) => {
                const { left, store } = order.parts.find((each) => each.store.id === one.storeId)!;

                return (
                  <StaffReturn
                    currency={order.totals.currency}
                    key={one.id}
                    left={left}
                    onAnswer={(answer) => change(answerReturn("admin", accessToken!, one.id, answer), `Saved. We told the buyer and ${store.name}.`)}
                    onGiveBack={(choice) => giveBack(store.id, choice)}
                    one={one}
                    sendBackTo={one.sendBackTo}
                    stall={store.name}
                    things={thingsFrom(store.id)}
                  >
                    {one.needsUs ? <DisputeMessages names={{ BUYER: order.buyer.fullName, STALL: store.name }} returnId={one.id} /> : null}
                  </StaffReturn>
                );
              })}
            </div>
          </section>
        ) : null}
      </OrderView>

      {part ? (
        <GiveBackDialog
          answerFirst={waiting && { href: "#returns", one: waiting }}
          currency={order.totals.currency}
          left={part.left}
          onClose={() => setGivingBackTo(null)}
          onGiveBack={(choice) => giveBack(part.store.id, choice)}
          things={thingsFrom(part.store.id)}
          title={`Give money back for ${part.store.name}`}
        />
      ) : null}
      {settling ? (
        <DecisionDialog
          action={ways[settling.how].action}
          needsReason={false}
          onClose={() => setSettling(null)}
          onDecide={settle}
          text={ways[settling.how].text}
          title={`${formatMoney(settling.refund.amountCents, order.totals.currency)} for ${order.buyer.fullName}`}
        />
      ) : null}
    </>
  );
}
