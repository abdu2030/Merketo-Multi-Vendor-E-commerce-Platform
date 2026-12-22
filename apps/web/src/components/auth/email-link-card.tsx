"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { AccountCard, AccountError, accountButtonClass, AccountText } from "@/components/auth/account-card";
import { ApiError } from "@/lib/api";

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
          If <strong className="break-words text-stone-900">{sentTo}</strong> has an account{sentText}
        </AccountText>
        <AccountText>
          Nothing after a few minutes? Look in your spam folder, or{" "}
          <button
            className="font-bold text-emerald-700 underline hover:text-emerald-900"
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
      <form className="mt-6 grid gap-4" noValidate onSubmit={handleSubmit}>
        {notice && !error ? <AccountError>{notice}</AccountError> : null}
        <label className="grid gap-2">
          <span className="text-sm font-bold text-stone-700">Email</span>
          <input
            aria-describedby={error ? "email-link-error" : undefined}
            aria-invalid={Boolean(error)}
            autoComplete="email"
            className="h-12 w-full min-w-0 rounded-2xl border border-stone-200 bg-stone-50 px-4 text-sm text-stone-900 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
            name="email"
            onChange={(event) => setEmail(event.target.value)}
            type="email"
            value={email}
          />
        </label>
        {error ? <div id="email-link-error"><AccountError>{error}</AccountError></div> : null}
        <button className={accountButtonClass} disabled={isSending} type="submit">
          {isSending ? "Sending..." : buttonLabel}
        </button>
      </form>
      <p className="mt-6 text-sm text-stone-600">
        <Link className="font-bold text-emerald-700 hover:text-emerald-900" href="/login">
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

  return error instanceof Error ? error.message : "We couldn’t send the email. Please try again.";
}
