"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useSeller } from "@/components/sellers/seller-shell";
import { Field } from "@/components/ui/field";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { messageFrom } from "@/lib/format";
import {
  SellerStoreSettings,
  StoreSettingsInput,
  getStoreSettings,
  updateStoreSettings,
} from "@/lib/seller-dashboard";

type FormState = {
  name: string;
  description: string;
  phone: string;
  bio: string;
};

const emptyForm: FormState = {
  name: "",
  description: "",
  phone: "",
  bio: "",
};

export function StoreSettingsForm() {
  const { accessToken } = useAuth();
  const { refresh } = useSeller();
  const [settings, setSettings] = useState<SellerStoreSettings | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!accessToken) {
      return;
    }

    getStoreSettings(accessToken)
      .then((data) => {
        setSettings(data);
        setForm({
          name: data.store.name,
          description: data.store.description,
          phone: data.sellerProfile.phone ?? "",
          bio: data.sellerProfile.bio ?? "",
        });
      })
      .catch((caughtError) => {
        setError(
          messageFrom(caughtError, "We couldn’t load your settings. Please try again.")
        );
      })
      .finally(() => setIsLoading(false));
  }, [accessToken]);

  function updateField(field: keyof FormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    const validationError = validateStoreSettings(form);

    if (validationError) {
      setError(validationError);
      return;
    }

    if (!accessToken) {
      setError("You’ve been signed out. Sign in again to save this.");
      return;
    }

    const payload: StoreSettingsInput = {
      name: form.name.trim(),
      description: form.description.trim(),
      phone: form.phone.trim() || undefined,
      bio: form.bio.trim() || undefined,
    };

    setIsSubmitting(true);

    try {
      const updated = await updateStoreSettings(payload, accessToken);
      setSettings(updated);
      setSuccess("Saved. Shoppers see your changes right away.");
      void refresh();
    } catch (caughtError) {
      setError(
        messageFrom(caughtError, "We couldn’t save your settings. Please try again.")
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading || !settings) {
    return (
      <>
        <PageHead title="Stall settings" />
        {isLoading ? <Loading>Loading your settings...</Loading> : <Notice className="mt-6">{error}</Notice>}
      </>
    );
  }

  const field = (name: keyof FormState) => ({
    className: "field",
    name,
    onChange: (event: { target: { value: string } }) => updateField(name, event.target.value),
    value: form[name]
  });

  return (
    <>
      <PageHead title="Stall settings" />
      <form className="mt-7 grid max-w-2xl gap-5" onSubmit={handleSubmit}>
        <Field label="Stall name">
          <input {...field("name")} type="text" />
        </Field>
        <Field label="What you sell">
          <textarea {...field("description")} rows={4} />
        </Field>
        <Field label="About you (optional)">
          <textarea {...field("bio")} rows={3} />
        </Field>
        <Field className="sm:max-w-xs" label="Phone (optional)">
          <input {...field("phone")} autoComplete="tel" type="tel" />
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        {success ? <Notice tone="good">{success}</Notice> : null}
        <button className="btn w-fit" disabled={isSubmitting} type="submit">
          {isSubmitting ? "Saving..." : "Save settings"}
        </button>
      </form>
      <p className="mt-10 border-t border-line pt-5 text-sm text-muted">
        Looking for what you sent us when you applied?{" "}
        <Link className="link text-ink" href="/dashboard/seller/status">
          See your application
        </Link>
      </p>
    </>
  );
}

function validateStoreSettings(form: FormState) {
  if (form.name.trim().length < 3) {
    return "Use at least 3 characters for your stall’s name.";
  }

  if (form.description.trim().length < 10) {
    return "Write at least 10 characters about what you sell.";
  }

  if (form.phone.trim() && form.phone.trim().length < 7) {
    return "Enter a phone number of at least 7 digits, or leave it empty.";
  }

  return "";
}
