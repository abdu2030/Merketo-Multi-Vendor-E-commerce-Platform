"use client";

import { type FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { moveOnTo } from "@/components/ui/move-to";
import { messageFrom } from "@/lib/format";
import { askForStockAlert } from "@/lib/stock-alerts";

/** For something that is sold out. People who are signed in only press the button. Everyone else types an address. */
export function StockAlert({ name, productId, variantId }: { name: string; productId: string; variantId?: string }) {
  const { accessToken, user } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [askedFor, setAskedFor] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState("");

  async function ask(address: string) {
    if (isAsking) {
      return;
    }

    setIsAsking(true);
    setError("");

    try {
      await askForStockAlert({ email: address, productId, variantId });
      setAskedFor(address);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t note that down. Please try again."));
    } finally {
      setIsAsking(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(email.trim());
  }

  if (askedFor) {
    return (
      <p className="break-words text-sm outline-none" ref={moveOnTo} role="status">
        We’ll email {askedFor} once, when it’s back.
      </p>
    );
  }

  return (
    <div className="text-sm">
      {isOpen ? (
        <form className="mt-3 flex flex-wrap items-end gap-2.5" onSubmit={submit}>
          <Field className="min-w-0 flex-[1_1_200px]" label="Your email">
            <input
              autoComplete="email"
              autoFocus
              className="field h-11"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </Field>
          <button className="btn btn-outline btn-small sm:h-11" disabled={isAsking} type="submit">
            {isAsking ? "One moment..." : "Email me"}
          </button>
          <p className="w-full text-muted">One email, when it’s back. Nothing else.</p>
        </form>
      ) : (
        <button
          className="link text-left"
          disabled={isAsking}
          onClick={() => (accessToken && user ? void ask(user.email) : setIsOpen(true))}
          type="button"
        >
          Email me when it’s back
          <span className="sr-only">: {name}</span>
        </button>
      )}
      {error ? <Notice className="mt-3">{error}</Notice> : null}
    </div>
  );
}
