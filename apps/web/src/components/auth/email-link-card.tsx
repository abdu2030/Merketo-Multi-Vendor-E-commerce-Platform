"use client";

import Link from "@/components/ui/link";
import { FormEvent, useState } from "react";
import { AccountCard, AccountError, AccountText } from "@/components/auth/account-card";
import { Field } from "@/components/ui/field";
import { ApiError } from "@/lib/api";
import { messageFrom } from "@/lib/format";

/** Asks for an email address, then sends that address a link. */
export function EmailLinkCard({
  buttonLabel,
  notice,
  send,
  sentText,
  text,
  title,
}: {
  buttonLabel: string;
  notice?: string;
  send: (email: string) => Promise<unknown>;
  sentText: string;
  text: string;
  title: string;
}) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = email.trim();
    const input = event.currentTarget.elements.namedItem("email") as HTMLInputElement;

    if (!address || input.validity.typeMismatch) {
      setError("Enter an email address, such as you@example.com.");
      input.focus();
      return;
    }

    setError("");
    setIsSending(true);

    try {
      await send(address);
      setSentTo(address);
    } catch (caughtError) {
      setError(messageFor(caughtError));
    } finally {
      setIsSending(false);
    }
  }

  if (sentTo) {
    return (
      <AccountCard title="Check your email">
        <AccountText>
          If <strong className="break-words font-semibold">{sentTo}</strong> has an account{sentText}
        </AccountText>
        <AccountText>
          Nothing after a few minutes? Look in your spam folder, or{" "}
          <button
            className="link"
            onClick={() => setSentTo("")}
            type="button"
          >
            send it again
          </button>
          .
        </AccountText>
      </AccountCard>
    );
  }

  return (
    <AccountCard title={title}>
      <AccountText>{text}</AccountText>
      <form className="mt-6 grid gap-5" noValidate onSubmit={handleSubmit}>
        {notice && !error ? <AccountError>{notice}</AccountError> : null}
        <Field label="Email">
          <input
            aria-describedby={error ? "email-link-error" : undefined}
            aria-invalid={Boolean(error)}
            autoComplete="email"
            className="field"
            name="email"
            onChange={(event) => setEmail(event.target.value)}
            type="email"
            value={email}
          />
        </Field>
        {error ? (
          <div id="email-link-error">
            <AccountError>{error}</AccountError>
          </div>
        ) : null}
        <button className="btn" disabled={isSending} type="submit">
          {isSending ? "Sending..." : buttonLabel}
        </button>
      </form>
      <p className="mt-6">
        <Link className="link" href="/login">
          Back to sign in
        </Link>
      </p>
    </AccountCard>
  );
}

function messageFor(error: unknown) {
  if (error instanceof ApiError && error.status === 429) {
    return "You’ve asked for several emails already. Wait 15 minutes, then try again.";
  }

  if (error instanceof ApiError && error.status >= 500) {
    return "We couldn’t send the email. Try again in a few minutes.";
  }

  return messageFrom(error, "We couldn’t send the email. Please try again.");
}
