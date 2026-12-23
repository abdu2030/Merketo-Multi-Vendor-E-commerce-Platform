"use client";

import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { SignInFrame } from "@/components/auth/sign-in-frame";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { pathAfterSignIn, registerPath, type Place } from "@/lib/after-sign-in";
import { messageFrom } from "@/lib/format";

export function SignInForm({ backTo }: { backTo?: Place }) {
  const router = useRouter();
  const { hasSessionEnded, isLoading, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [needsOtp, setNeedsOtp] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }

    setIsSubmitting(true);

    try {
      await signIn({ email: email.trim(), password, ...(needsOtp && { otp }) });
      router.replace(pathAfterSignIn(backTo));
    } catch (caughtError) {
      if (caughtError instanceof Error && caughtError.message === "An administrator authenticator code is required.") {
        setNeedsOtp(true);
        setOtp("");
      }

      setError(messageFrom(caughtError, "We couldn’t sign you in. Please try again."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SignInFrame>
      <h1 className="text-5xl">Welcome back</h1>
      <p className="mt-3">
        New here?{" "}
        <Link className="link" href={registerPath(backTo)}>
          Create an account
        </Link>
      </p>
      {hasSessionEnded ? <Notice className="mt-6">You’ve been signed out. Sign in again to carry on.</Notice> : null}
      <form className="mt-8 grid gap-5" onSubmit={handleSubmit}>
        <Field label="Email">
          <input
            autoComplete="email"
            className="field"
            name="email"
            onChange={(event) => {
              setEmail(event.target.value);
              setNeedsOtp(false);
              setOtp("");
            }}
            type="email"
            value={email}
          />
        </Field>
        <Field label="Password">
          <input
            autoComplete="current-password"
            className="field"
            name="password"
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            value={password}
          />
        </Field>
        <Link className="link w-fit text-sm" href="/password-reset">
          Forgot your password?
        </Link>
        {needsOtp ? (
          <Field label="Authenticator code">
            <input
              autoComplete="one-time-code"
              autoFocus
              className="field"
              inputMode="numeric"
              maxLength={6}
              onChange={(event) => setOtp(event.target.value)}
              pattern="[0-9]{6}"
              required
              value={otp}
            />
          </Field>
        ) : null}
        {error ? <Notice>{error}</Notice> : null}
        <button className="btn" disabled={isSubmitting || isLoading} type="submit">
          {isSubmitting ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </SignInFrame>
  );
}
