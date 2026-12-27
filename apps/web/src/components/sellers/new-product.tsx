"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import { CategoryField } from "@/components/sellers/category-field";
import { Field } from "@/components/ui/field";
import Link from "@/components/ui/link";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { getCategories } from "@/lib/categories";
import { getFees } from "@/lib/fees";
import { problemsFrom } from "@/lib/format";
import { startProductDraft } from "@/lib/seller-products";

/** Without the fees, someone can still add a product. */
const getChoices = () => Promise.all([getCategories(), getFees().catch(() => null)]);

/** Asks just enough to keep a draft. Everything else is saved while the seller works on it. */
export function NewProduct() {
  const router = useRouter();
  const { accessToken } = useAuth();
  const { data: choices, error: loadError, isLoading, reload } = useOwnData(getChoices, "We couldn’t load the categories. Please try again.");
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [error, setError] = useState("");
  const [isStarting, setIsStarting] = useState(false);

  async function start(event: FormEvent) {
    event.preventDefault();
    setIsStarting(true);
    setError("");

    try {
      const { id } = await startProductDraft({ categoryId, title: title.trim() }, accessToken ?? "");
      // Going back leads to the products, not to a form that would start another one.
      router.replace(`/dashboard/seller/products/${id}`);
    } catch (caught) {
      setError(problemsFrom(caught, "We couldn’t start this product. Please try again."));
      setIsStarting(false);
    }
  }

  return (
    <>
      <Link className="py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href="/dashboard/seller/products">
        Your products
      </Link>
      <div className="mt-2">
        <PageHead title="Add a product">Start with a name. Then add photos, a price and the rest, and stop whenever you like. We keep it as a draft.</PageHead>
      </div>
      {choices ? (
        <form className="mt-7 grid max-w-xl gap-5" onSubmit={(event) => void start(event)}>
          <Field hint="Say what it is, the way a shopper would search for it." label="Name">
            <input className="field" maxLength={200} minLength={3} onChange={(event) => setTitle(event.target.value)} placeholder="Speckled Cobalt Tumbler" required value={title} />
          </Field>
          <CategoryField categories={choices[0]} fees={choices[1]} onChange={setCategoryId} value={categoryId} />
          {error ? <Notice>{error}</Notice> : null}
          <button className="btn w-fit" disabled={isStarting} type="submit">
            {isStarting ? "One moment..." : "Continue"}
          </button>
        </form>
      ) : isLoading ? (
        <Loading>One moment...</Loading>
      ) : (
        <Notice className="mt-6">
          {loadError}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      )}
    </>
  );
}
