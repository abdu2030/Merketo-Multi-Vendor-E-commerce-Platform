"use client";

import { type ReactNode, useState } from "react";
import { AnswerReturnDialog } from "@/components/orders/answer-return-dialog";
import { GiveBackDialog, RefundableThing } from "@/components/orders/give-back-dialog";
import { ReturnCard, ReturnedThing } from "@/components/orders/return-card";
import { formatDate, formatDays, formatMoney } from "@/lib/format";
import type { GiveBackChoice, MoneyLeft } from "@/lib/refunds";
import { isMissing, isOpen, isWithUs, type ReturnAnswer, type StaffReturn } from "@/lib/returns";

/** A return for the seller or an administrator, with the dialogs to answer it and to give the money back. */
export function StaffReturn({
  about,
  children,
  currency,
  left,
  one,
  onAnswer,
  onGiveBack,
  sendBackTo,
  stall = null,
  things
}: {
  /** Which order it is from, when the page doesn't say so already. */
  about?: string;
  /** What else helps to decide, above the buttons. */
  children?: ReactNode;
  currency: string;
  /** What the buyer still can get back from this stall for the whole order. */
  left?: MoneyLeft;
  one: StaffReturn & { helpNote?: string | null; needsUs?: boolean };
  onAnswer: (answer: ReturnAnswer) => Promise<void>;
  onGiveBack: (choice: GiveBackChoice) => Promise<void>;
  sendBackTo: string | null;
  /** Null for the seller, who is the stall. */
  stall?: string | null;
  things: (RefundableThing & ReturnedThing)[];
}) {
  const [open, setOpen] = useState<"answer" | "money" | "refuse" | null>(null);
  const money = (cents: number) => formatMoney(cents, currency);
  const { answer, answeredBy, answers, courier, helpNote, status, trackingNumber, trackingPage } = one;
  const isDecided = answeredBy === "ADMIN";
  const isComingBack = status === "ACCEPTED" || status === "SENT";
  // The stall answers first. An administrator steps in when it doesn't, or when the buyer doesn't agree.
  const neverCame = isMissing(one);
  const isUrgent = stall ? Boolean(one.needsUs) : status === "ASKED";
  const close = () => setOpen(null);

  return (
    <ReturnCard about={about} isUrgent={isUrgent} one={one} things={things} title={titleOf(one, stall, money)}>
      <div className="mt-3 grid max-w-2xl gap-2">
        {isOpen(one) ? (
          <p>
            The buyer expects {money(one.amountCents)} back{one.missing.deliveryCents ? ", with what they paid for delivery" : ""}.{" "}
            {neverCame
              ? stall
                ? ""
                : "Find out where it is. If you can’t, give the money back."
              : one.stallPays
                ? `${stall ? `${stall} pays` : "You pay"} the postage.`
                : "They pay the postage."}{" "}
            {one.sendBy ? `They have until ${formatDays(one.sendBy, one.sendBy)} to send it.` : ""}
          </p>
        ) : null}
        {isComingBack && answer ? (
          <p>
            <span className="block text-sm font-medium">Where they send it</span>
            <span className="whitespace-pre-line break-words [overflow-wrap:anywhere]">{answer}</span>
          </p>
        ) : null}
        {status === "SENT" && one.sentAt ? (
          <p className="break-words [overflow-wrap:anywhere]">
            {[`Sent ${formatDate(one.sentAt)}`, courier, trackingNumber].filter(Boolean).join(", ")}{" "}
            {trackingPage ? (
              <a className="link" href={trackingPage} rel="noreferrer" target="_blank">
                Track it<span className="sr-only">, opens in a new tab</span>
              </a>
            ) : null}
          </p>
        ) : null}
        {status === "SENT" && one.needsUs ? <p className="font-semibold">The buyer still waits for the money. We have to find out whether {stall} has it.</p> : null}
        {answer && (status === "REFUSED" || (status === "REFUNDED" && isDecided)) ? (
          <p className="whitespace-pre-line break-words [overflow-wrap:anywhere]">
            {isDecided ? "Velabro" : (stall ?? "You")}: {answer}
          </p>
        ) : null}
        {isWithUs(one) ? (
          <p className="break-words font-semibold [overflow-wrap:anywhere]">The buyer asked Velabro to look at it{helpNote ? `: “${helpNote}”` : "."}</p>
        ) : null}
        {isWithUs(one) && !stall ? <p>We read what you wrote to each other about this order. If there is more that we should know, write it to the buyer there.</p> : null}
      </div>
      {children}
      {answers.length ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          {isComingBack || !answers.some((way) => way !== "GIVE_BACK") ? (
            <>
              <button className="btn btn-small" onClick={() => setOpen("money")} type="button">
                Give money back
              </button>
              {answers.includes("REFUSE") ? (
                <button className="link text-sm" onClick={() => setOpen("refuse")} type="button">
                  Say no
                </button>
              ) : null}
            </>
          ) : (
            <button className={isUrgent ? "btn btn-small" : "link text-sm"} onClick={() => setOpen("answer")} type="button">
              {isUrgent || status === "ASKED" ? "Answer" : "Change the answer"}
            </button>
          )}
        </div>
      ) : null}

      {open === "answer" || open === "refuse" ? (
        <AnswerReturnDialog
          answers={open === "refuse" ? ["REFUSE"] : answers}
          onAnswer={(chosen) => onAnswer(chosen).then(close)}
          onClose={close}
          onGiveBack={() => setOpen("money")}
          one={one}
          sendBackTo={sendBackTo}
          stall={stall}
        />
      ) : null}
      {open === "money" && left ? (
        <GiveBackDialog currency={currency} forReturn={one} left={left} onClose={close} onGiveBack={(choice) => onGiveBack(choice).then(close)} things={things} title={neverCame ? "Give money back" : "Give money back for this return"} />
      ) : null}
    </ReturnCard>
  );
}

function titleOf(one: StaffReturn, stall: string | null, money: (cents: number) => string) {
  const { answerBy, answeredBy, refundCents, status } = one;

  switch (status) {
    case "ASKED": {
      const day = answerBy ? formatDays(answerBy, answerBy) : "";
      const isLate = answerBy !== null && answerBy < new Date().toISOString().slice(0, 10);

      if (stall) return isLate ? `${stall} didn’t answer by ${day}` : `${stall} has until ${day} to answer`;

      return isLate ? `Late, your answer was due ${day}` : `Answer by ${day}`;
    }
    case "ACCEPTED":
      return "The buyer can send it back";
    case "SENT":
      return `On its way back to ${stall ?? "you"}`;
    case "REFUNDED":
      return refundCents ? `The buyer got ${money(refundCents)} back` : "The buyer has the money back";
    case "REFUSED":
      return answeredBy === "ADMIN" ? "Velabro said no" : `${stall ?? "You"} said no`;
    default:
      return isMissing(one) ? "It arrived after all" : "The buyer is keeping it";
  }
}
