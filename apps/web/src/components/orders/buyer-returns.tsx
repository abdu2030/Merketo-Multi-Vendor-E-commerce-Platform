"use client";

import { useState } from "react";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { ArrivedDialog } from "@/components/orders/arrived-dialog";
import { ReturnCard } from "@/components/orders/return-card";
import { SendBackDialog } from "@/components/orders/send-back-dialog";
import { formatDays, formatMoney } from "@/lib/format";
import { BuyerOrderDetail, changeOrder, OrderAccess } from "@/lib/orders";
import { isMissing, isWithUs, nameReturns, OrderReturn } from "@/lib/returns";

type Step = "arrived" | "help" | "sent" | "withdraw";

/** What the buyer gives back, and what they can do about it now. */
export function BuyerReturns({ access, onChange, order }: { access: OrderAccess; onChange: (request: Promise<BuyerOrderDetail>, text: string) => Promise<void>; order: BuyerOrderDetail }) {
  const [open, setOpen] = useState<{ one: OrderReturn; step: Step } | null>(null);
  const nameOf = ({ storeId }: OrderReturn) => order.items.find(({ store }) => store.id === storeId)!.store.name;
  const money = (cents: number) => formatMoney(cents, order.totals.currency);

  /** The first delivery comes back only when the buyer keeps nothing. */
  const losesDelivery = ({ id, storeId }: OrderReturn) => order.returns.some((other) => other.id !== id && other.storeId === storeId && other.missing.deliveryCents > 0);

  if (!order.returns.length) {
    return null;
  }

  async function take(change: string, body: object, text: string) {
    await onChange(changeOrder(access, `returns/${open!.one.id}/${change}`, body), text);
    setOpen(null);
  }

  return (
    <section aria-labelledby="returns" className="mt-7">
      <h2 className="text-2xl" id="returns">
        {nameReturns(order.returns)}
      </h2>
      <div className="mt-3 grid gap-5">
        {order.returns.map((one) => {
          const stall = nameOf(one);
          const steps = stepsFor(one);

          return (
            <ReturnCard key={one.id} one={one} things={order.items} title={titleOf(one, stall, money)}>
              <Explanation money={money} one={one} stall={stall} />
              {steps.length ? (
                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
                  {steps.map(({ isMain, label, step }) => (
                    <button className={isMain ? "btn btn-small" : "link text-sm"} key={step} onClick={() => setOpen({ one, step })} type="button">
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </ReturnCard>
          );
        })}
      </div>

      {open?.step === "sent" ? (
        <SendBackDialog
          one={open.one}
          onClose={() => setOpen(null)}
          onSend={(sent) => take("sent", sent, `Thank you. ${nameOf(open.one)} knows that it’s on its way.`)}
          stall={nameOf(open.one)}
        />
      ) : null}
      {open?.step === "withdraw" ? (
        <DecisionDialog
          action="Yes, keep it"
          needsReason={false}
          onClose={() => setOpen(null)}
          onDecide={() => take("withdraw", {}, "You’re keeping it, so there is nothing to send back.")}
          text={`We tell ${nameOf(open.one)} that you don’t want to return it any more. You don’t get any money back for it${losesDelivery(open.one) ? ", or for the delivery of this order" : ""}.`}
          title="Keep it after all?"
        />
      ) : null}
      {open?.step === "arrived" ? (
        <ArrivedDialog
          onArrived={(items) => take("arrived", { items }, "Good. If something is wrong with it, you can return it.")}
          onClose={() => setOpen(null)}
          stall={nameOf(open.one)}
          things={open.one.items.filter(({ itemId }) => open.one.mayStillCome.includes(itemId)).map(({ itemId, quantity }) => ({ ...order.items.find(({ id }) => id === itemId)!, quantity }))}
        />
      ) : null}
      {open?.step === "help" ? (
        <DecisionDialog
          action="Ask Velabro"
          needsReason
          onClose={() => setOpen(null)}
          onDecide={(note) => take("help", { note }, "We’re going to look at it. You get an email when we’ve decided.")}
          reasonLabel="What should we know?"
          text={`We read what you and ${nameOf(open.one)} wrote to each other about this order, and then we decide. ${nameOf(open.one)} doesn’t see what you write here. You can ask us once.`}
          title="Ask Velabro to look at it"
        />
      ) : null}
    </section>
  );
}

function titleOf(one: OrderReturn, stall: string, money: (cents: number) => string) {
  const { answeredBy, refundCents, status } = one;

  switch (status) {
    case "ASKED":
      return isMissing(one) ? `We asked ${stall} where it is` : `We asked ${stall} about your return`;
    case "ACCEPTED":
      return `Send it back to ${stall}`;
    case "SENT":
      return `On its way back to ${stall}`;
    case "REFUNDED":
      return refundCents ? `You got ${money(refundCents)} back` : "You got your money back";
    default:
      if (isMissing(one)) return `${answeredBy === "ADMIN" ? "Velabro" : stall} doesn’t give you money back for this`;

      return answeredBy === "ADMIN" ? "You can’t return this" : `${stall} doesn’t take it back`;
  }
}

function stepsFor(one: OrderReturn): { isMain?: boolean; label: string; step: Step }[] {
  const { canAskForHelp, mayStillCome, status } = one;
  const keep = { label: "Keep it after all", step: "withdraw" } as const;
  const help = canAskForHelp ? [{ label: "Ask Velabro to look at it", step: "help" } as const] : [];

  if (isMissing(one)) return [...help, ...(mayStillCome.length ? [{ label: "It’s here now", step: "arrived" } as const] : [])];
  if (status === "ASKED") return [keep];
  if (status === "ACCEPTED") return [{ isMain: true, label: "I’ve sent it", step: "sent" }, keep];
  if (status === "SENT") return [{ label: "Change the tracking number", step: "sent" }];

  return help;
}

function Explanation({ money, one, stall }: { money: (cents: number) => string; one: OrderReturn; stall: string }) {
  const { amountCents, answer, answerBy, answeredBy, courier, sendBy, stallPays, status, trackingNumber, trackingPage } = one;
  const isDecided = answeredBy === "ADMIN";

  return (
    <div className="mt-3 grid max-w-2xl gap-2">
      {status === "ASKED" && answerBy ? <p>They have until {formatDays(answerBy, answerBy)} to answer. After that, we look at it ourselves, and read what you wrote to each other about this order.</p> : null}
      {status === "ACCEPTED" ? (
        <>
          <p>
            <span className="block text-sm font-medium">Where to send it</span>
            <span className="whitespace-pre-line break-words [overflow-wrap:anywhere]">{answer}</span>
          </p>
          <p>
            {sendBy ? `Send it by ${formatDays(sendBy, sendBy)}. ` : ""}
            {stallPays ? `${stall} pays the postage.` : "You pay the postage."} You get {money(amountCents)} back when they have it.
          </p>
        </>
      ) : null}
      {status === "SENT" ? (
        <>
          {courier || trackingNumber ? (
            <p className="break-words [overflow-wrap:anywhere]">
              {[courier, trackingNumber].filter(Boolean).join(", ")}{" "}
              {trackingPage ? (
                <a className="link" href={trackingPage} rel="noreferrer" target="_blank">
                  Track it<span className="sr-only">, opens in a new tab</span>
                </a>
              ) : null}
            </p>
          ) : null}
          <p>You get {money(amountCents)} back when {stall} has it.</p>
        </>
      ) : null}
      {status === "REFUNDED" ? <p>Under “Money back” you can read when to expect it.</p> : null}
      {answer && (status === "REFUSED" || (status === "REFUNDED" && isDecided)) ? (
        <p className="break-words [overflow-wrap:anywhere]">
          {isDecided ? "Velabro" : stall}: {answer}
        </p>
      ) : null}
      {isWithUs(one) ? (
        <p className="font-semibold">We’re looking at it for you. You get an email when we’ve decided.</p>
      ) : null}
      {one.mayStillCome.length && status !== "ASKED" ? <p>If it comes after all, tell us here. Then you can still return it when something is wrong with it.</p> : null}
    </div>
  );
}
