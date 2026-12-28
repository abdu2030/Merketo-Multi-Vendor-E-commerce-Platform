"use client";

import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import { FeeWords } from "@/components/sellers/fee-words";
import { Agree } from "@/components/shop/agree";
import { Field } from "@/components/ui/field";
import { Notice, PageHead } from "@/components/ui/states";
import { getFees } from "@/lib/fees";
import { messageFrom } from "@/lib/format";
import { createSellerApplication } from "@/lib/seller-applications";

type FormState = {
  storeName: string;
  storeDescription: string;
  phone: string;
  address: string;
  businessDocument: string;
};

const initialState: FormState = {
  storeName: "",
  storeDescription: "",
  phone: "",
  address: "",
  businessDocument: "",
};

export function SellerApplicationForm() {
  const router = useRouter();
  const { accessToken } = useAuth();
  const { data: fees, error: feesError, reload: loadFees } = useOwnData(getFees, "We couldn’t load what we keep of a sale.");
  const [form, setForm] = useState(initialState);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  function updateField(field: keyof FormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const validationError = validateSellerApplication(form);

    if (validationError) {
      setError(validationError);
      return;
    }

    if (!accessToken) {
      setError("You’ve been signed out. Sign in again to send this.");
      return;
    }

    setIsSubmitting(true);

    try {
      await createSellerApplication(
        {
          storeName: form.storeName.trim(),
          storeDescription: form.storeDescription.trim(),
          phone: form.phone.trim(),
          address: form.address.trim(),
          businessDocument: form.businessDocument.trim() || undefined,
        },
        accessToken,
      );
      router.replace("/dashboard/seller/status");
    } catch (caughtError) {
      setError(
        messageFrom(caughtError, "We couldn’t send your application. Please try again.")
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const field = (name: keyof FormState) => ({
    className: "field",
    name,
    onChange: (event: { target: { value: string } }) => updateField(name, event.target.value),
    value: form[name]
  });

  return (
    <>
      <PageHead title="Open a stall">
        <p>
          Tell us what you make or sell. We read every application. Once yours is approved, you can set up your stall. Already applied?{" "}
          <Link className="link text-ink" href="/dashboard/seller/status">
            Check your application
          </Link>
        </p>
        <p className="mt-2">
          {fees ? (
            <FeeWords fees={fees} />
          ) : feesError ? (
            <>
              {feesError}{" "}
              <button className="link" onClick={() => void loadFees()} type="button">
                Try again
              </button>
            </>
          ) : (
            "One moment..."
          )}
        </p>
      </PageHead>
      <form className="mt-8 grid max-w-2xl gap-5" onSubmit={handleSubmit}>
        <Field label="Stall name">
          <input {...field("storeName")} placeholder="Fern & Clay" type="text" />
        </Field>
        <Field hint="At least 20 characters. Shoppers will see this." label="What do you sell?">
          <textarea {...field("storeDescription")} placeholder="Tableware and textiles, fired and woven in small runs." rows={4} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Business phone">
            <input {...field("phone")} autoComplete="tel" type="tel" />
          </Field>
          <Field hint="A web address, if you have one." label="Link to a business document (optional)">
            <input {...field("businessDocument")} placeholder="https://" type="url" />
          </Field>
        </div>
        <Field label="Business address">
          <textarea {...field("address")} autoComplete="street-address" rows={3} />
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        <button className="btn w-fit" disabled={isSubmitting} type="submit">
          {isSubmitting ? "Sending..." : "Send application"}
        </button>
        <Agree by="sending it" />
      </form>
    </>
  );
}

function validateSellerApplication(form: FormState) {
  if (form.storeName.trim().length < 3) {
    return "Use at least 3 characters for your stall’s name.";
  }

  if (form.storeDescription.trim().length < 20) {
    return "Write at least 20 characters about what you sell.";
  }

  if (form.phone.trim().length < 7) {
    return "Enter a business phone number of at least 7 digits.";
  }

  if (form.address.trim().length < 5) {
    return "Enter your business address.";
  }

  if (form.businessDocument.trim()) {
    try {
      const url = new URL(form.businessDocument.trim());

      if (!["http:", "https:"].includes(url.protocol)) {
        return "The document link must start with http or https.";
      }
    } catch {
      return "The document link isn’t a web address. Leave it empty if you don’t have one.";
    }
  }

  return "";
}
