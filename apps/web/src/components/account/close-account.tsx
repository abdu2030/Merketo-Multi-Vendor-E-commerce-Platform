"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import Link from "@/components/ui/link";
import { Notice } from "@/components/ui/states";
import { type AuthUser, closeAccount } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { messageFrom } from "@/lib/format";

export function CloseAccount({ role, token }: { role: AuthUser["role"]; token: string }) {
  const [isOpen, setIsOpen] = useState(false);

  // An administrator takes someone off the team first.
  if (role === "ADMIN" || role === "SUPPORT") {
    return null;
  }

  return (
    <section className="mt-12 lg:mt-14">
      <h2 className="text-2xl">Close your account</h2>
      {role === "SELLER" ? (
        <p className="mt-2 max-w-xl text-muted">
          You have a stall, so its orders and your money have to be settled first. Write to us, and we close both for you. Our address is on the page{" "}
          <Link className="link" href="/privacy">
            Privacy
          </Link>
          .
        </p>
      ) : (
        <>
          <p className="mt-2 max-w-xl text-muted">We delete your details, and you can’t sign in any more.</p>
          <button className="btn btn-outline mt-5" onClick={() => setIsOpen(true)} type="button">
            Close your account
          </button>
        </>
      )}
      {isOpen ? <ClosingDialog hasApplied={role === "PENDING_SELLER"} onClose={() => setIsOpen(false)} token={token} /> : null}
    </section>
  );
}

function ClosingDialog({ hasApplied, onClose, token }: { hasApplied: boolean; onClose: () => void; token: string }) {
  const { signOut } = useAuth();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isClosing, setIsClosing] = useState(false);

  async function close(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsClosing(true);

    try {
      await closeAccount(token, password);
      // This page leads whoever is signed out to the sign-in page, so leave it first.
      window.location.replace("/account-closed");
      void signOut();
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t close your account. Please try again."));
      setIsClosing(false);
    }
  }

  return (
    <Dialog isBusy={isClosing} onClose={onClose} title="Close your account">
      <form className="mt-3 grid gap-5" onSubmit={close}>
        <p>You can’t undo this, and we can’t bring your account back either.</p>
        <dl className="border-b border-line">
          <Part title="What we delete">
            Your name, email address, phone number and addresses, what’s in your cart, what you saved and which stalls you follow{hasApplied ? ", and your application for a stall" : ""}.
          </Part>
          <Part title="What stays, without your name">
            What you bought and where we sent it, what you wrote to stalls, and your reviews. If you don’t want a review to stay, delete it first. You find it with its order.
          </Part>
          <Part title="What you can’t do any more">See your orders, or ask for a return.</Part>
        </dl>
        <Field hint="So that nobody else can close it." label={`Your ${BRAND} password`}>
          <input autoComplete="current-password" className="field" name="password" onChange={(event) => setPassword(event.target.value)} required type="password" value={password} />
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isClosing} type="submit">
            {isClosing ? "Closing..." : "Close my account"}
          </button>
          <button className="link" disabled={isClosing} onClick={onClose} type="button">
            Keep it
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Part({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <div className="border-t border-line py-3">
      <dt className="font-semibold">{title}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}
