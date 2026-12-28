"use client";

import Link from "@/components/ui/link";
import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { AwningField } from "@/components/sellers/awning-field";
import { useSeller } from "@/components/sellers/seller-shell";
import { stallColor } from "@/components/ui/awning";
import { PauseButton, PauseNotice } from "@/components/sellers/stall-pause";
import { Field } from "@/components/ui/field";
import { StallPhotoField } from "@/components/sellers/stall-photo-field";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { RETURN_DAYS } from "@/lib/brand";
import { messageFrom } from "@/lib/format";
import type { StallColor } from "@/lib/named-stall";
import {
  SellerStoreSettings,
  StoreSettingsInput,
  getStoreSettings,
  updateStoreSettings,
} from "@/lib/seller-dashboard";

const LONGEST_NOTE = 600;

type FormState = {
  name: string;
  description: string;
  phone: string;
  bio: string;
  deliveryNote: string;
  returnsNote: string;
  awningColor: StallColor;
};

const emptyForm: FormState = {
  name: "",
  description: "",
  phone: "",
  bio: "",
  deliveryNote: "",
  returnsNote: "",
  awningColor: "GREEN",
};

export function StoreSettingsForm() {
  const { accessToken } = useAuth();
  const { error: stallError, isOpen, overview, refresh } = useSeller();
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
          // It starts as a copy of the description, and the stall's page doesn't say the same thing twice.
          bio: data.sellerProfile.bio === data.store.description ? "" : (data.sellerProfile.bio ?? ""),
          deliveryNote: data.store.deliveryNote ?? "",
          returnsNote: data.store.returnsNote ?? "",
          awningColor: stallColor(data.store),
        });
      })
      .catch((caughtError) => {
        setError(
          messageFrom(caughtError, "We couldn’t load your settings. Please try again.")
        );
      })
      .finally(() => setIsLoading(false));
  }, [accessToken]);

  function updateField<Name extends keyof FormState>(field: Name, value: FormState[Name]) {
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
      phone: form.phone.trim() || null,
      bio: form.bio.trim() || null,
      deliveryNote: form.deliveryNote.trim() || null,
      returnsNote: form.returnsNote.trim() || null,
      // Nobody chose the colour that a stall starts with, so it isn't sent as a choice.
      awningColor: settings && form.awningColor === stallColor(settings.store) ? undefined : form.awningColor,
    };

    setIsSubmitting(true);

    try {
      const updated = await updateStoreSettings(payload, accessToken);
      setSettings(updated);
      setSuccess(isOpen ? "Saved. Shoppers see your changes right away." : "Saved.");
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

  const field = (name: Exclude<keyof FormState, "awningColor">) => ({
    className: "field",
    name,
    onChange: (event: { target: { value: string } }) => updateField(name, event.target.value),
    value: form[name]
  });

  return (
    <>
      <PageHead title="Stall settings">
        Everything here except your phone number {isOpen ? "is" : "will be"} on{" "}
        {isOpen ? (
          <Link className="link text-ink" href={`/stalls/${settings.store.slug}`}>
            your stall’s page
          </Link>
        ) : (
          "your stall’s page"
        )}
        .
      </PageHead>
      <PauseNotice />
      <StallPhotoField
        onSaved={(bannerUrl) => {
          setSettings((current) => current && { ...current, store: { ...current.store, bannerUrl } });
          void refresh();
        }}
        photoUrl={settings.store.bannerUrl}
      />
      <form className="mt-9 grid max-w-2xl gap-5 border-t border-line pt-8" onSubmit={handleSubmit}>
        <AwningField onChange={(color) => updateField("awningColor", color)} value={form.awningColor} />
        <Field label="Stall name">
          <input {...field("name")} type="text" />
        </Field>
        <Field hint="One or two sentences, right under your stall’s name." label="What you sell">
          <textarea {...field("description")} rows={3} />
        </Field>
        <Field hint="Who you are, how you started and how things are made." label="Your story (optional)">
          <textarea {...field("bio")} rows={6} />
        </Field>
        <Field hint="For example “We fire on Tuesdays, so most pots leave us on Wednesday.”" label="How you send orders (optional)">
          <textarea {...field("deliveryNote")} maxLength={LONGEST_NOTE} rows={3} />
        </Field>
        <Field
          hint={`Buyers always get ${RETURN_DAYS} days. Add what else they should know, such as “Please send it back unused and in its box.”`}
          label="Returns (optional)"
        >
          <textarea {...field("returnsNote")} maxLength={LONGEST_NOTE} rows={3} />
        </Field>
        <Field className="sm:max-w-xs" hint="Only the marketplace team sees this." label="Phone (optional)">
          <input {...field("phone")} autoComplete="tel" type="tel" />
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        {success ? <Notice tone="good">{success}</Notice> : null}
        <button className="btn w-fit" disabled={isSubmitting} type="submit">
          {isSubmitting ? "Saving..." : "Save settings"}
        </button>
      </form>
      {overview?.setup ? null : (
        <section className="mt-10 border-t border-line pt-8">
          <h2 className="text-2xl">Take a break</h2>
          <p className="mb-5 mt-2 max-w-2xl text-muted">
            For a holiday, or when there is too much to do. Shoppers can still look around, but they can’t buy anything until you open again.
          </p>
          {stallError ? (
            <Notice className="mb-5 max-w-2xl">
              {stallError}{" "}
              <button className="link" onClick={() => void refresh()} type="button">
                Try again
              </button>
            </Notice>
          ) : null}
          <PauseButton />
        </section>
      )}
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

  if (form.bio.trim() && form.bio.trim().length < 10) {
    return "Write at least 10 characters for your story, or leave it empty.";
  }

  if (form.phone.trim() && form.phone.trim().length < 7) {
    return "Enter a phone number of at least 7 digits, or leave it empty.";
  }

  return "";
}
