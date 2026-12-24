"use client";

import Link from "@/components/ui/link";
import { FormEvent, useState } from "react";
import { AccountCard, AccountError, AccountText } from "@/components/auth/account-card";
import { useAuth } from "@/components/auth/auth-provider";
import { EmailLinkCard } from "@/components/auth/email-link-card";
import { NewPasswordField } from "@/components/auth/new-password-field";
import { ApiError } from "@/lib/api";
import { isBadEmailLink, requestPasswordReset, resetPassword } from "@/lib/auth";
import { messageFrom } from "@/lib/format";
import { passwordError } from "@/lib/password";

export function PasswordResetClient({ token }: { token: string }) {
  const { signOut, user } = useAuth();
  const [password, setPassword] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  const [isDone, setIsDone] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("password") as HTMLInputElement;
    const problem = passwordError(password);
    setError("");
    setFieldError(problem);

    if (problem) {
      input.focus();
      return;
    }

    setIsSaving(true);

    try {
      await resetPassword(token, password);
      setIsDone(true);

      // The API has ended every session, so this browser must not look signed in.
      if (user) {
        await signOut();
      }
    } catch (caughtError) {
      if (isBadEmailLink(caughtError)) {
        setLinkFailed(true);
      } else if (caughtError instanceof ApiError && caughtError.status >= 500) {
        setError("We couldn’t save your password. Try again in a few minutes.");
      } else {
        setError(messageFrom(caughtError, "We couldn’t save your password. Please try again."));
      }
    } finally {
      setIsSaving(false);
    }
  }

  if (!token || linkFailed) {
    return (
      <EmailLinkCard
        buttonLabel="Send reset link"
        notice={linkFailed ? "This link has expired or was already used." : undefined}
        send={requestPasswordReset}
        sentText=" has an account, we’ve sent a link to choose a new password. It works once, for a short time."
        text="Enter your account email and we’ll send you a link to choose a new password."
        title="Reset your password"
      />
    );
  }

  if (isDone) {
    return (
      <AccountCard title="Your password is changed">
        <AccountText>We signed you out on every device. Sign in with your new password to continue.</AccountText>
        <Link className="btn mt-6" href="/login">
          Sign in
        </Link>
      </AccountCard>
    );
  }

  return (
    <AccountCard title="Choose a new password">
      <form className="mt-6 grid gap-5" noValidate onSubmit={handleSubmit}>
        <NewPasswordField
          error={fieldError ?? (password ? passwordError(password) : undefined)}
          label="New password"
          onChange={(value) => {
            setPassword(value);
            setFieldError(undefined);
          }}
          value={password}
        />
        {error ? <AccountError>{error}</AccountError> : null}
        <button className="btn" disabled={isSaving} type="submit">
          {isSaving ? "Saving..." : "Save new password"}
        </button>
      </form>
    </AccountCard>
  );
}
