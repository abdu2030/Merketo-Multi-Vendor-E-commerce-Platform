"use client";

import { Agree } from "@/components/shop/agree";
import Link from "@/components/ui/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { NewPasswordField } from "@/components/auth/new-password-field";
import { SignInFrame } from "@/components/auth/sign-in-frame";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { pathAfterSignIn, signInPath, type Place } from "@/lib/after-sign-in";
import { ApiError } from "@/lib/api";
import type { RegisterInput } from "@/lib/auth";
import { messageFrom } from "@/lib/format";
import { passwordError } from "@/lib/password";

type FieldErrors = Partial<Record<keyof RegisterInput, string>>;

function FieldError({ field, errors }: { field: keyof RegisterInput; errors: FieldErrors }) {
  return errors[field] ? (
    <span id={`${field}-error`} className="mt-1.5 block text-sm text-tomato">{errors[field]}</span>
  ) : null;
}

export function RegisterForm({ backTo }: { backTo?: Place }) {
  const router = useRouter();
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const passwordFeedback = fieldErrors.password ?? (password ? passwordError(password) : undefined);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = { fullName: fullName.trim(), email: email.trim(), phone: phone.trim() || undefined, password };
    const errors: FieldErrors = {};
    setError("");

    function showFieldErrors(errors: FieldErrors) {
      setFieldErrors(errors);
      const firstInput = form.elements.namedItem(Object.keys(errors)[0]);
      if (firstInput instanceof HTMLInputElement) firstInput.focus();
    }

    const nameLength = Array.from(input.fullName).length;
    if (nameLength < 2 || nameLength > 80) {
      errors.fullName = "Enter a name between 2 and 80 characters.";
    }
    const emailInput = form.elements.namedItem("email") as HTMLInputElement;
    if (!input.email || emailInput.validity.typeMismatch) {
      errors.email = "Enter an email address, such as you@example.com.";
    } else if (Array.from(input.email).length > 254) {
      errors.email = "Use an email address of 254 characters or fewer.";
    }
    if (Array.from(input.phone ?? "").length > 30) {
      errors.phone = "Use 30 characters or fewer for your phone number.";
    }
    const passwordMessage = passwordError(password);
    if (passwordMessage) errors.password = passwordMessage;
    if (Object.keys(errors).length) {
      showFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      await signUp(input);
      router.replace(pathAfterSignIn(backTo));
    } catch (caughtError) {
      if (caughtError instanceof ApiError) {
        for (const { field, messages } of caughtError.fields) {
          if (Object.hasOwn(input, field) && messages.length) {
            errors[field as keyof RegisterInput] = messages.join(" ");
          }
        }
        if (caughtError.status === 409) {
          errors.email = "Try signing in with this email address, or use a different email to register.";
        }
        if (Object.keys(errors).length) {
          showFieldErrors(errors);
          return;
        }
        if (caughtError.status >= 500) {
          setError("The marketplace couldn’t finish your signup. Try signing in, or try again in a few minutes.");
          return;
        }
      }
      setError(messageFrom(caughtError, "We couldn’t create your account. Please try again."));
    } finally {
      setIsSubmitting(false);
    }
  }

  const field = (name: keyof RegisterInput) => ({
    "aria-describedby": fieldErrors[name] ? `${name}-error` : undefined,
    "aria-invalid": Boolean(fieldErrors[name]),
    className: "field",
    name
  });

  return (
    <SignInFrame>
      <h1 className="text-5xl">Create an account</h1>
      <p className="mt-3">
        Already have one?{" "}
        <Link className="link" href={signInPath(backTo)}>
          Sign in
        </Link>
      </p>
      <form
        className="mt-8 grid gap-5"
        noValidate
        onChange={(event) => {
          if (!(event.target instanceof HTMLInputElement)) return;
          const field = event.target.name as keyof RegisterInput;
          if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
          setError("");
        }}
        onSubmit={handleSubmit}
      >
        <Field label="Full name">
          <input {...field("fullName")} autoComplete="name" onChange={(event) => setFullName(event.target.value)} required type="text" value={fullName} />
          <FieldError errors={fieldErrors} field="fullName" />
        </Field>
        <Field label="Email">
          <input {...field("email")} autoComplete="email" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
          <FieldError errors={fieldErrors} field="email" />
        </Field>
        <Field label="Phone (optional)">
          <input {...field("phone")} autoComplete="tel" onChange={(event) => setPhone(event.target.value)} type="tel" value={phone} />
          <FieldError errors={fieldErrors} field="phone" />
        </Field>
        <NewPasswordField error={passwordFeedback} label="Password" onChange={setPassword} value={password} />
        {error ? <Notice>{error}</Notice> : null}
        <button className="btn" disabled={isSubmitting} type="submit">
          {isSubmitting ? "Creating account..." : "Create account"}
        </button>
        <Agree by="creating an account" />
        <p className="text-sm text-muted">Want to sell? Create your account first, then open a stall from it.</p>
      </form>
    </SignInFrame>
  );
}
