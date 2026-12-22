"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccountCard, accountButtonClass, AccountText } from "@/components/auth/account-card";
import { useAuth } from "@/components/auth/auth-provider";
import { EmailLinkCard } from "@/components/auth/email-link-card";
import { confirmEmail, isBadEmailLink, requestEmailVerification } from "@/lib/auth";

type View = "checking" | "confirmed" | "bad_link" | "unavailable";

export function VerifyEmailClient({ token }: { token: string }) {
  const { user } = useAuth();
  const [view, setView] = useState<View>("checking");
  const started = useRef(false);

  const confirm = useCallback(async () => {
    setView("checking");

    try {
      await confirmEmail(token);
      setView("confirmed");
    } catch (error) {
      setView(isBadEmailLink(error) ? "bad_link" : "unavailable");
    }
  }, [token]);

  useEffect(() => {
    // A link works once, so a second run would report a good link as used.
    if (token && !started.current) {
      started.current = true;
      void confirm();
    }
  }, [confirm, token]);

  if (!token || view === "bad_link") {
    return (
      <EmailLinkCard
        buttonLabel="Send confirmation link"
        notice={token ? "This link has expired or was already used. If you’ve confirmed your email before, you don’t need to do anything." : undefined}
        send={requestEmailVerification}
        sentText=" that isn’t confirmed yet, we’ve sent a new link. Only the newest link works."
        text="Enter your account email and we’ll send you a link to confirm it."
        title="Confirm your email"
      />
    );
  }

  if (view === "confirmed") {
    return (
      <AccountCard title="Your email is confirmed">
        <AccountText>Thanks. There’s nothing else you need to do.</AccountText>
        <Link className={`mt-6 ${accountButtonClass}`} href={user ? "/dashboard" : "/login"}>
          {user ? "Go to your account" : "Sign in"}
        </Link>
      </AccountCard>
    );
  }

  if (view === "unavailable") {
    return (
      <AccountCard title="We couldn’t confirm your email">
        <AccountText>Your link may still be fine. Check your connection, then try again.</AccountText>
        <button className={`mt-6 ${accountButtonClass}`} onClick={() => void confirm()} type="button">
          Try again
        </button>
      </AccountCard>
    );
  }

  return (
    <AccountCard title="Confirming your email">
      <AccountText>This can take up to a minute.</AccountText>
    </AccountCard>
  );
}
