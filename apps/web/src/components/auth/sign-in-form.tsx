"use client";

import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { FormEvent, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { SignInFrame } from "@/components/auth/sign-in-frame";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { pathAfterSignIn, registerPath, type Place } from "@/lib/after-sign-in";
import { messageFrom } from "@/lib/format";

/** Which second step the server asks for, by what it answers. */
const EMAILED = "We emailed you a code. Enter it to sign in.";
const codeFrom: Record<string, "app" | "email"> = {
  "An administrator authenticator code is required.": "app",
  "Use the newest code that we emailed you. You can ask for another one in a few minutes.": "email",
  [EMAILED]: "email"
};

export function SignInForm({ backTo }: { backTo?: Place }) {
  const router = useRouter();
  const { hasSessionEnded, isLoading, signIn } = useAuth();
  const form = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [codeIsIn, setCodeIsIn] = useState<"app" | "email" | null>(null);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submit(codeIsIn ? otp : undefined);
  }

  async function submit(code?: string) {
    setError("");

    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      form.current?.querySelector<HTMLElement>(email.trim() ? "[name=password]" : "[name=email]")?.focus();
      return;
    }

    setIsSubmitting(true);

    try {
      await signIn({ email: email.trim(), password, ...(code && { otp: code }) });
      router.replace(pathAfterSignIn(backTo));
    } catch (caughtError) {
      const message = messageFrom(caughtError, "We couldn’t sign you in. Please try again.");

      if (codeFrom[message]) {
        setCodeIsIn(codeFrom[message]);
        setOtp("");
      }

      // Nothing went wrong when the code is on its way.
      setError(message === EMAILED ? "" : message);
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
      <form className="mt-8 grid gap-5" onSubmit={handleSubmit} ref={form}>
        <Field label="Email">
          <input
            autoComplete="email"
            className="field"
            name="email"
            onChange={(event) => {
              setEmail(event.target.value);
              setCodeIsIn(null);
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
        {codeIsIn ? (
          <Field hint={codeIsIn === "email" ? `We sent it to ${email.trim()}. It works for 10 minutes.` : undefined} label={codeIsIn === "email" ? "Code from your email" : "Authenticator code"}>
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
        {codeIsIn === "email" ? (
          <button className="link w-fit text-sm" disabled={isSubmitting} onClick={() => void submit()} type="button">
            Email me a new code
          </button>
        ) : null}
        {error ? <Notice>{error}</Notice> : null}
        <button className="btn" disabled={isSubmitting || isLoading} type="submit">
          {isSubmitting ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </SignInFrame>
  );
}
