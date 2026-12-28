"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import { CategoryField } from "@/components/sellers/category-field";
import { OptionEditor } from "@/components/sellers/option-editor";
import { PhotoTiles } from "@/components/sellers/photo-tiles";
import { ProductPreview } from "@/components/sellers/product-preview";
import { useSeller } from "@/components/sellers/seller-shell";
import { useProductForm } from "@/components/sellers/use-product-form";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import Link from "@/components/ui/link";
import { Loading, Notice } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { Category, getCategories } from "@/lib/categories";
import { Fees, getFees } from "@/lib/fees";
import { formatDays, formatMoney, messageFrom } from "@/lib/format";
import { findProblems, isDraft, listMissing, type ProductForm } from "@/lib/product-form";
import { afterSaving, deleteProductDraft, getSellerProduct, type ProductStatus, type SellerProductDetail } from "@/lib/seller-products";

const PRODUCTS = "/dashboard/seller/products";
const SALE_PRICES = "/dashboard/seller/sale-prices";

/** What a save has done, from how the product was before. Nothing is in the shop while the stall isn't open yet. */
function tellSaved(before: ProductStatus, now: ProductStatus, isOpen: boolean) {
  if (now === "PENDING_REVIEW") {
    return before === "APPROVED"
      ? `Saved. We check what’s new first${isOpen ? ", so shoppers can’t see it until then" : ""}.`
      : before === "PENDING_REVIEW"
        ? "Saved. It’s still waiting for our check."
        : `Sent for review.${isOpen ? " It’s in the shop once we’ve checked it." : ""}`;
  }

  if (now === "APPROVED") {
    return isOpen ? "Saved. It’s still in the shop." : "Saved.";
  }

  return `It’s ${before === "APPROVED" && isOpen ? "out of the shop" : "a draft again"}. Only you can see it.`;
}

export function ProductEditor({ productId }: { productId: string }) {
  const get = useCallback((token: string) => Promise.all([afterSaving().then(() => getSellerProduct(productId, token)), getCategories(), getFees().catch(() => null)]), [productId]);
  const { data, error, reload } = useOwnData(get, "We couldn’t open that product. Please try again.");

  return (
    <>
      <Link className="py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href={PRODUCTS}>
        Your products
      </Link>
      {data ? (
        <Editor categories={data[1]} fees={data[2]} key={productId} product={data[0]} />
      ) : error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : (
        <Loading>Opening your product...</Loading>
      )}
    </>
  );
}

function Editor({ categories, fees, product }: { categories: Category[]; fees: Fees | null; product: SellerProductDetail }) {
  const { edit, form, hasUnsavable, isChanged, isSaving, pause, problem, resume, save, saved, setProblem } = useProductForm(product);
  const [dialog, setDialog] = useState<"delete" | "preview" | null>(null);
  const [message, setMessage] = useState("");
  const photoUrls = useRef<string[]>([]);
  const { isOpen, refresh } = useSeller();
  const { sale, status } = saved;
  const isInShop = status === "APPROVED" && isOpen;
  const savesItself = isDraft(status);
  const problems: Record<string, string> = findProblems(form);
  const missing = listMissing(form);
  const isKnown = categories.some(({ id }) => id === product.categoryId);

  // Photos stay on this device while the page is open, even after they have been sent.
  useEffect(() => () => photoUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const field = (name: "description" | "price" | "stock" | "tags" | "title") => ({
    "aria-describedby": problems[name] ? `${name}-problem` : undefined,
    "aria-invalid": Boolean(problems[name]),
    className: "field",
    name,
    onChange: ({ target }: { target: { value: string } }) => change({ [name]: target.value }),
    value: form[name]
  });

  function change(update: Partial<ProductForm> | ((form: ProductForm) => Partial<ProductForm>)) {
    setMessage("");
    setProblem("");
    edit(update);
  }

  function addPhotos(files: File[]) {
    const added = files.map((file) => {
      const url = URL.createObjectURL(file);
      photoUrls.current.push(url);
      return { file, key: url, url };
    });
    change(({ photos }) => ({ photos: [...photos, ...added] }));
  }

  async function saveNow(next?: ProductStatus) {
    const [wrong] = Object.values(problems).filter(Boolean);
    setMessage("");

    // Taking something out of the shop can't wait until every box is right.
    if (wrong && next !== "DRAFT") {
      return setProblem(wrong);
    }

    if (next === "PENDING_REVIEW" && missing.length) {
      return setProblem(`It still needs ${missing.join(", ")}.`);
    }

    const result = await save({ status: next });

    if (result) {
      setMessage(tellSaved(status, result.status, isOpen));
      // A new stall counts what is left, and this can be the last thing.
      void refresh();
    }
  }

  return (
    <>
      <h1 className="mt-2 break-words text-4xl lg:text-5xl">{form.title.trim() || "No name yet"}</h1>
      {status === "REJECTED" ? (
        <p className="mt-6 max-w-2xl whitespace-pre-line border-l-[3px] border-tomato bg-linen px-4 py-3">
          {saved.turnedDownBecause ? `We couldn’t put this in the shop: ${saved.turnedDownBecause}` : "We couldn’t put this in the shop."} Change it, then send it again.
        </p>
      ) : null}
      <form
        className="mt-7 grid gap-x-14 lg:grid-cols-[minmax(0,1fr)_260px]"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();

          // Enter in a box shouldn't send a draft away.
          if (!savesItself) void saveNow();
        }}
      >
        <div className="grid max-w-2xl content-start gap-6">
          <PhotoTiles onAdd={addPhotos} onChange={(update) => change(({ photos }) => ({ photos: update(photos) }))} photos={form.photos} waitsForSave={!savesItself} />
          <Field label="Name" problem={problems.title} problemId="title-problem">
            <input {...field("title")} maxLength={200} />
          </Field>
          <Field hint="Say what it’s made of, how big it is and how to look after it." label="Description">
            <textarea {...field("description")} maxLength={10000} rows={7} />
          </Field>
          <div className="grid items-start gap-5 sm:grid-cols-3">
            <Field
              hint={form.options.options.length ? "For every choice without its own price." : undefined}
              label={form.options.options.length ? "Usual price in US dollars" : "Price in US dollars"}
              problem={problems.price}
              problemId="price-problem"
            >
              <input {...field("price")} disabled={Boolean(sale)} inputMode="decimal" placeholder="19.99" />
            </Field>
            {form.options.options.length ? null : (
              <Field label="How many you have" problem={problems.stock} problemId="stock-problem">
                <input {...field("stock")} inputMode="numeric" />
              </Field>
            )}
            <CategoryField
              categories={isKnown ? categories : [...categories, { ...product.category, description: null, hasSale: false, parentId: null }]}
              fees={fees}
              onChange={(categoryId) => (categoryId ? change({ categoryId }) : undefined)}
              value={form.categoryId}
            />
          </div>
          {sale ? (
            <Notice tone="note">
              {sale.isOn ? "Shoppers pay" : "Its sale price is"} {formatMoney(sale.priceCents, saved.currency)}
              {sale.isOn ? ` until ${formatDays(sale.endsOn, sale.endsOn)}` : `, ${formatDays(sale.startsOn, sale.endsOn)}`}. The usual price can’t change before the sale ends.{" "}
              <Link className="link" href={SALE_PRICES}>
                Change or end the sale
              </Link>
            </Notice>
          ) : null}
          <OptionEditor form={form.options} onChange={(options) => change({ options })} photos={form.photos} usualPrice={form.price} />
          <Field hint="Separate them with commas. Shoppers can search for these." label="Search words (optional)" problem={problems.tags} problemId="tags-problem">
            <input {...field("tags")} placeholder="mug, ceramic, gift" />
          </Field>
          <p className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-4 text-sm">
            {savesItself ? (
              <button className="link py-2" onClick={() => setDialog("delete")} type="button">
                {status === "DRAFT" ? "Delete this draft" : "Delete this product"}
              </button>
            ) : (
              <button className="link py-2" disabled={isSaving} onClick={() => void saveNow("DRAFT")} type="button">
                {isInShop ? "Take it out of the shop" : "Take it back to drafts"}
              </button>
            )}
            {isInShop ? (
              <>
                {sale ? null : (
                  <Link className="link py-2" href={`${SALE_PRICES}?product=${product.id}`}>
                    Set a sale price
                  </Link>
                )}
                <Link className="link py-2" href={`/products/${saved.slug}`}>
                  See it in the shop
                </Link>
              </>
            ) : null}
          </p>
        </div>

        <div className="bottom-bar sticky bottom-0 z-10 -mx-4 mt-6 grid gap-3 border-t border-line bg-paper px-4 py-3 sm:-mx-6 sm:px-6 lg:bottom-auto lg:top-8 lg:mx-0 lg:mt-0 lg:self-start lg:border-0 lg:p-0">
          <p className="flex items-center justify-between gap-4 text-sm">
            <StatusText label={isInShop ? "In the shop" : undefined} status={status} />
            <span className={hasUnsavable || (problem && isChanged) ? "font-semibold text-tomato" : "text-muted"}>
              {isSaving ? "Saving..." : hasUnsavable ? "Not all saved" : !isChanged ? "Saved" : problem || !savesItself ? "Not saved yet" : "Saving..."}
            </span>
          </p>
          {problem ? (
            <Notice>
              {problem}{" "}
              {savesItself && isChanged ? (
                <button className="link" onClick={() => void save()} type="button">
                  Try again
                </button>
              ) : null}
            </Notice>
          ) : message ? (
            <Notice tone="good">{message}</Notice>
          ) : savesItself && missing.length ? (
            <p className="text-sm text-muted">Still needed: {missing.join(", ")}.</p>
          ) : status === "APPROVED" ? (
            <p className="hidden text-sm text-muted lg:block">If you change the words, category or photos, we check it again first.{isInShop ? " Shoppers can’t see it until then." : null}</p>
          ) : null}
          <div className="flex gap-2.5 lg:grid">
            {savesItself ? (
              <button className="btn flex-1" onClick={() => void saveNow("PENDING_REVIEW")} type="button">
                Send for review
              </button>
            ) : (
              <button className="btn flex-1" disabled={isSaving || !isChanged} type="submit">
                {isSaving ? "Saving..." : "Save changes"}
              </button>
            )}
            <button className="btn btn-outline" onClick={() => setDialog("preview")} type="button">
              Preview
            </button>
          </div>
        </div>
      </form>
      {dialog === "preview" ? <ProductPreview form={form} onClose={() => setDialog(null)} saved={saved} /> : null}
      {dialog === "delete" ? <DeleteDialog onClose={() => setDialog(null)} pause={pause} product={saved} resume={resume} /> : null}
    </>
  );
}

function DeleteDialog({ onClose, pause, product, resume }: { onClose: () => void; pause: () => Promise<unknown>; product: SellerProductDetail; resume: () => void }) {
  const router = useRouter();
  const { accessToken } = useAuth();
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  async function remove() {
    setIsBusy(true);
    setError("");

    try {
      await pause();
      await deleteProductDraft(product.id, accessToken ?? "");
      router.replace(PRODUCTS);
    } catch (caught) {
      resume();
      setError(messageFrom(caught, "We couldn’t delete it. Please try again."));
      setIsBusy(false);
    }
  }

  return (
    <Dialog isBusy={isBusy} onClose={onClose} title={`Delete ${product.title}?`}>
      <p className="mt-3">Its words and photos are gone for good.</p>
      {error ? <Notice className="mt-4">{error}</Notice> : null}
      <div className="mt-6 flex flex-wrap items-center gap-6">
        <button className="btn" disabled={isBusy} onClick={() => void remove()} type="button">
          {isBusy ? "Deleting..." : "Delete it"}
        </button>
        <button className="link" disabled={isBusy} onClick={onClose} type="button">
          Keep it
        </button>
      </div>
    </Dialog>
  );
}
