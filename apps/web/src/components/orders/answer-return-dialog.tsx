"use client";

import { FormEvent, useId, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { messageFrom } from "@/lib/format";
import { type Answer, isMissing, type ReturnAnswer, type StaffReturn } from "@/lib/returns";

const SHORTEST_TEXT = 5;

/** Lets a seller or an administrator say yes or no to a return. Choosing an amount happens in a dialog of its own. */
export function AnswerReturnDialog({
  answers,
  onAnswer,
  onClose,
  onGiveBack,
  one,
  sendBackTo,
  stall
}: {
  answers: Answer[];
  onAnswer: (answer: ReturnAnswer) => Promise<void>;
  onClose: () => void;
  onGiveBack: () => void;
  one: StaffReturn;
  /** Where this stall told its last buyer to send something. */
  sendBackTo: string | null;
  /** Null for the seller, who is the stall. */
  stall: string | null;
}) {
  const id = useId();
  // What it opened with. The API says so when that isn't right any more.
  const [{ status }] = useState(one);
  const [how, setHow] = useState<Answer | "">(answers.length === 1 ? answers[0] : "");
  const [texts, setTexts] = useState({ SEND_BACK: sendBackTo ?? "", REFUSE: "" });
  const [showsProblems, setShowsProblems] = useState(false);
  const [refusal, setRefusal] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const gotLess = status === "REFUNDED";
  const neverCame = isMissing(one);
  const words: Record<Answer, { label: string; note: string }> = {
    SEND_BACK: { label: "Let them send it back", note: "They get their money when it’s back." },
    GIVE_BACK: gotLess
      ? { label: "Give back more", note: "You choose the amount next." }
      : { label: "Give the money back now", note: one.sentAt || neverCame ? "You choose the amount next." : "They keep it. You choose the amount next." },
    REFUSE: gotLess ? { label: "Leave it as it is", note: "They don’t get more money back." } : { label: "Say no", note: neverCame ? "They don’t get any money back. Tell them where it is." : "They keep it, and don’t get any money back." }
  };
  const text = how === "SEND_BACK" || how === "REFUSE" ? texts[how] : "";
  const problem =
    how === "SEND_BACK" && text.trim().length < SHORTEST_TEXT
      ? "Enter the address that they send it to."
      : how === "REFUSE" && text.trim().length < SHORTEST_TEXT
        ? "Tell the buyer why, in 5 characters or more."
        : refusal || undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowsProblems(true);
    setError("");
    const { elements } = event.currentTarget;
    const focusText = () => (elements.namedItem("text") as HTMLElement | null)?.focus();

    if (!how) {
      setError("Choose what to answer.");
      return;
    }

    if (how === "GIVE_BACK") {
      onGiveBack();
      return;
    }

    if (problem) {
      focusText();
      return;
    }

    setIsSaving(true);

    try {
      await onAnswer({ how, status, text: text.trim() });
    } catch (caught) {
      const aboutText = caught instanceof ApiError ? caught.fields.find(({ field }) => field === "text") : undefined;

      setIsSaving(false);

      if (aboutText) {
        setRefusal(aboutText.messages.join(" "));
        focusText();
      } else {
        setError(messageFrom(caught, "We couldn’t save your answer. Please try again."));
      }
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={answers.length === 1 ? words[answers[0]].label : neverCame ? "Answer the buyer" : "Answer this return"}>
      <form className="mt-4 grid gap-5" noValidate onSubmit={submit}>
        {answers.length > 1 ? (
          <fieldset>
            <legend className="sr-only">Your answer</legend>
            <ul className="border-b border-line">
              {answers.map((answer) => (
                <li className="border-t border-line" key={answer}>
                  <label className="flex cursor-pointer gap-3 py-3">
                    <input
                      checked={how === answer}
                      className="tick mt-[3px]"
                      name="how"
                      onChange={() => {
                        setHow(answer);
                        setShowsProblems(false);
                        setRefusal("");
                        setError("");
                      }}
                      type="radio"
                      value={answer}
                    />
                    <span>
                      <span className="block font-medium">{words[answer].label}</span>
                      <span className="block text-sm text-muted">{words[answer].note}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        ) : null}
        {how === "SEND_BACK" || how === "REFUSE" ? (
          <Field
            hint={how === "REFUSE" ? "The buyer reads this in an email and on their order." : hintAboutPostage(one.stallPays, stall)}
            label={how === "REFUSE" ? "Why?" : "Where should they send it?"}
            problem={showsProblems ? problem : undefined}
            problemId={`${id}-text`}
          >
            <textarea
              aria-describedby={showsProblems && problem ? `${id}-text` : undefined}
              aria-invalid={showsProblems && Boolean(problem)}
              className="field"
              maxLength={600}
              name="text"
              onChange={(event) => {
                setRefusal("");
                setTexts((before) => ({ ...before, [how]: event.target.value }));
              }}
              rows={4}
              value={text}
            />
          </Field>
        ) : null}
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : how === "GIVE_BACK" ? "Choose the amount" : "Send your answer"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Close
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function hintAboutPostage(stallPays: boolean, stall: string | null) {
  if (!stallPays) return "The buyer pays the postage.";

  return `${stall ? `${stall} pays` : "You pay"} the postage for this one, so also say how: with a label you send them, or a courier who picks it up.`;
}
