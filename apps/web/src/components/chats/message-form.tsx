"use client";

import { FormEvent, useId, useRef, useState } from "react";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { useLeaveWarning } from "@/components/ui/use-leave-warning";
import { BRAND } from "@/lib/brand";
import { problemsFrom } from "@/lib/format";

/** Writes to the other side. What someone typed stays when it couldn't be sent. */
export function MessageForm({ label, onSend }: { label: string; onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const problemId = useId();

  useLeaveWarning(Boolean(text.trim()), { question: "Leave without sending your message?" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setProblem(text.trim() ? "" : "Write a message first.");

    if (!text.trim() || isSending) {
      field.current?.focus();
      return;
    }

    setIsSending(true);

    try {
      await onSend(text.trim());
      setText("");
      field.current?.focus();
    } catch (caught) {
      setError(problemsFrom(caught, "We couldn’t send that. Please try again."));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <form className="grid gap-4" noValidate onSubmit={submit}>
      <Field hint={`Keep every payment on ${BRAND}. We can’t help with money that was paid another way.`} label={label} problem={problem} problemId={problemId}>
        <textarea
          aria-describedby={problem ? problemId : undefined}
          aria-invalid={Boolean(problem)}
          className="field"
          maxLength={2000}
          onChange={(event) => setText(event.target.value)}
          readOnly={isSending}
          ref={field}
          rows={3}
          value={text}
        />
      </Field>
      {error ? <Notice>{error}</Notice> : null}
      <button className="btn justify-self-start" disabled={isSending} type="submit">
        {isSending ? "Sending..." : "Send"}
      </button>
    </form>
  );
}
