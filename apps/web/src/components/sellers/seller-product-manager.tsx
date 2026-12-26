"use client";

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { OptionEditor } from "@/components/sellers/option-editor";
import { useSeller } from "@/components/sellers/seller-shell";
import { Field } from "@/components/ui/field";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { Loading, Notice } from "@/components/ui/states";
import { messageFrom, plural } from "@/lib/format";
import { Category, getCategories } from "@/lib/categories";
import { findOptionsProblem, noOptions, OptionsForm, readOptionsForm, toVariants } from "@/lib/option-form";
import { MOST_PHOTO_BYTES, PHOTO_TYPES, readPhoto } from "@/lib/photo-file";
import {
  SellerProductDetail,
  getSellerProduct,
  updateSellerProduct,
  uploadSellerProductImage,
} from "@/lib/seller-products";

/** Starts the key of a photo that hasn’t been uploaded yet. */
const NEW_PHOTO = "new-";

type ProductFormState = {
  categoryId: string;
  title: string;
  description: string;
  price: string;
  stockQuantity: string;
  tags: string;
  /** KEEP leaves a product that’s on sale on sale. */
  status: "DRAFT" | "PENDING_REVIEW" | "KEEP";
};

const emptyForm: ProductFormState = {
  categoryId: "",
  title: "",
  description: "",
  price: "",
  stockQuantity: "0",
  tags: "",
  status: "DRAFT",
};

const savedMessages = {
  DRAFT: "Saved as a draft. Only you can see it.",
  KEEP: "Saved. It’s still on sale.",
  PENDING_REVIEW: "Sent for review. It goes on sale once we’ve checked it."
};

const allowedImageTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export function SellerProductManager({ productId }: { productId: string }) {
  const { accessToken } = useAuth();
  const { refresh } = useSeller();
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<SellerProductDetail | null>(null);
  const [form, setForm] = useState<ProductFormState>(emptyForm);
  const [options, setOptions] = useState<OptionsForm>(noOptions);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [newPhotos, setNewPhotos] = useState<{ key: string; url: string }[]>([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function load() {
      // A new sign-in token is no reason to throw away what was typed.
      if (!accessToken || selectedProduct?.id === productId) {
        return;
      }

      setIsLoading(true);
      setError("");

      try {
        const [product, nextCategories] = await Promise.all([getSellerProduct(productId, accessToken), getCategories()]);

        if (!mounted) {
          return;
        }

        setCategories(nextCategories);
        show(product);
      } catch (caughtError) {
        if (mounted) {
          setError(
            messageFrom(caughtError, "We couldn’t open that product. Please try again.")
          );
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }

    void load();

    return () => {
      mounted = false;
    };
  }, [accessToken, productId]);

  useEffect(() => {
    const photos = imageFiles.map((file, index) => ({ key: NEW_PHOTO + index, url: URL.createObjectURL(file) }));

    setNewPhotos(photos);
    // These ids belonged to the files that were picked before.
    setOptions((current) => ({ ...current, photos: mapValues(current.photos, (id) => (id.startsWith(NEW_PHOTO) ? "" : id)) }));

    return () => photos.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [imageFiles]);

  function updateField(field: keyof ProductFormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function show(product: SellerProductDetail) {
    setSelectedProduct(product);
    setImageFiles([]);
    setOptions(readOptionsForm(product));
    setForm({
      categoryId: product.categoryId,
      title: product.title,
      description: product.description ?? "",
      price: centsToPrice(product.priceCents),
      stockQuantity: String(product.stockQuantity),
      tags: product.tags?.join(", ") ?? "",
      status: product.status === "APPROVED" ? "KEEP" : product.status === "PENDING_REVIEW" ? "PENDING_REVIEW" : "DRAFT",
    });
  }

  function handleImageSelection(files: FileList | null) {
    const selectedFiles = Array.from(files ?? []);
    const invalidFile = selectedFiles.find(
      (file) => !allowedImageTypes.has(file.type) || file.size > MOST_PHOTO_BYTES,
    );

    if (invalidFile) {
      setImageFiles([]);
      setError("Photos must be PNG, JPG, WEBP or GIF files of up to 5 MB each.");
      return;
    }

    setError("");
    setImageFiles(selectedFiles);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    const validationError = validateProductForm(form) || findOptionsProblem(options);

    if (validationError) {
      setError(validationError);
      return;
    }

    if (!accessToken || !selectedProduct) {
      setError("You’ve been signed out. Sign in again to save this.");
      return;
    }

    // The server knows what we have checked, so it decides whether something on sale needs another look.
    const status = form.status === "KEEP" ? undefined : form.status;

    // Stock the seller didn’t touch is left out, so that saving doesn’t undo a sale made in the meantime.
    const stockQuantity = Number(form.stockQuantity);
    const isStockChanged = selectedProduct.optionNames.length > 0 || stockQuantity !== selectedProduct.stockQuantity;

    setIsSaving(true);

    try {
      const priceCents = priceToCents(form.price);
      const payload = {
        categoryId: form.categoryId,
        title: form.title.trim(),
        description: form.description.trim(),
        priceCents,
        ...toOptionsInput(options, priceCents, selectedProduct),
        status,
        tags: form.tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      };
      const savedProduct = await updateSellerProduct(selectedProduct.id, isStockChanged ? { ...payload, stockQuantity } : payload, accessToken);

      const uploadedIds: Record<string, string> = {};
      let statusSeen = savedProduct.status;

      for (let index = 0; index < imageFiles.length; index += 1) {
        const file = imageFiles[index];

        const { image, status: next } = await uploadSellerProductImage(savedProduct.id, { file: await readPhoto(file), statusSeen }, accessToken);
        statusSeen = next;
        uploadedIds[NEW_PHOTO + index] = image.id;
      }

      if (Object.values(options.photos).some((id) => id in uploadedIds)) {
        const photos = mapValues(options.photos, (id) => uploadedIds[id] ?? id);
        await updateSellerProduct(savedProduct.id, toOptionsInput({ ...options, photos }, priceCents, savedProduct), accessToken);
      }

      const next = await getSellerProduct(productId, accessToken);
      show(next);
      setSuccess(savedMessages[next.status === "APPROVED" ? "KEEP" : next.status === "PENDING_REVIEW" ? next.status : "DRAFT"]);
      void refresh();
    } catch (caughtError) {
      setError(
        messageFrom(caughtError, "We couldn’t save the product. Please try again.")
      );
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return <Loading>Opening your product...</Loading>;
  }

  if (!selectedProduct) {
    return <Notice>{error}</Notice>;
  }

  const field = (name: keyof ProductFormState) => ({
    className: "field",
    name,
    onChange: (event: { target: { value: string } }) => updateField(name, event.target.value),
    value: form[name]
  });

  return (
    <>
      <Link className="py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href="/dashboard/seller/products">
        Your products
      </Link>
      <h1 className="mt-2 break-words text-4xl lg:text-5xl">{selectedProduct.title}</h1>
      {selectedProduct.images.length ? (
        <div className="mt-6 flex flex-wrap gap-2.5">
          {selectedProduct.images.map((image) => (
            <Photo alt={image.altText ?? selectedProduct.title} className="h-[84px] w-[84px]" key={image.id} src={image.url} />
          ))}
        </div>
      ) : null}
      <form className="mt-7 grid max-w-2xl gap-5" onSubmit={handleSubmit}>
        <Field label="Name">
          <input {...field("title")} />
        </Field>
        <Field hint="At least 20 characters. Say what it’s made of, how big it is and how to look after it." label="Description">
          <textarea {...field("description")} rows={6} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Price in US dollars">
            <input {...field("price")} inputMode="decimal" placeholder="19.99" />
          </Field>
          {options.options.length ? null : (
            <Field label="How many you have">
              <input {...field("stockQuantity")} inputMode="numeric" />
            </Field>
          )}
          <Field label="Category">
            <select {...field("categoryId")}>
              <option value="">Choose one</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          hint={
            imageFiles.length
              ? `${plural(imageFiles.length, "photo")} ready. They’re added when you save.`
              : "PNG, JPG, WEBP or GIF, up to 5 MB each. Square photos in daylight look best."
          }
          label={selectedProduct.images.length ? "Add more photos" : "Photos"}
        >
          <input
            accept={PHOTO_TYPES}
            key={selectedProduct.updatedAt}
            className="field h-auto py-2 file:mr-4 file:h-8 file:cursor-pointer file:rounded file:border-0 file:bg-linen file:px-3 file:font-semibold file:text-ink"
            multiple
            onChange={(event) => handleImageSelection(event.target.files)}
            type="file"
          />
        </Field>
        <OptionEditor form={options} onChange={setOptions} photos={[...selectedProduct.images.map(({ id, url }) => ({ key: id, url })), ...newPhotos]} usualPrice={form.price} />
        <Field hint="Separate them with commas. Shoppers can search for these." label="Search words (optional)">
          <input {...field("tags")} placeholder="mug, ceramic, gift" />
        </Field>
        <Field
          hint={selectedProduct.status === "APPROVED" ? "If you change the words, category or photos, we check it again first." : undefined}
          label="When you save"
        >
          <select {...field("status")}>
            {selectedProduct.status === "APPROVED" ? <option value="KEEP">Keep it on sale</option> : null}
            <option value="DRAFT">{selectedProduct.status === "APPROVED" ? "Take it off sale and keep a draft" : "Keep it as a draft"}</option>
            {selectedProduct.status === "APPROVED" ? null : <option value="PENDING_REVIEW">Send it for review</option>}
          </select>
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        {success ? <Notice tone="good">{success}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : "Save changes"}
          </button>
        </div>
      </form>
    </>
  );
}

function validateProductForm(form: ProductFormState) {
  if (!form.categoryId) {
    return "Choose a category.";
  }

  if (form.title.trim().length < 3) {
    return "Use at least 3 characters for the name.";
  }

  if (form.description.trim().length < 20) {
    return "Write at least 20 characters about it.";
  }

  if (!Number.isFinite(priceToCents(form.price)) || priceToCents(form.price) < 1) {
    return "Enter a price above zero.";
  }

  if (!/^\d+$/.test(form.stockQuantity) || Number(form.stockQuantity) < 0) {
    return "Enter how many you have, as a whole number.";
  }

  return "";
}

/** What to save. Stock the seller didn’t touch is left out, so that saving doesn’t undo a sale made in the meantime. */
function toOptionsInput(form: OptionsForm, usualPriceCents: number, saved: SellerProductDetail) {
  const before = new Map(saved.variants.map(({ optionValues, stockQuantity }) => [JSON.stringify(optionValues).toLowerCase(), stockQuantity]));

  return {
    optionNames: form.options.map(({ name }) => name.trim()),
    // A new photo has no id until it has been uploaded, and that comes after saving the product.
    variants: toVariants(form, usualPriceCents, (key) => (key.startsWith(NEW_PHOTO) ? null : key || null)).map(({ stockQuantity, ...variant }) =>
      before.get(JSON.stringify(variant.optionValues).toLowerCase()) === stockQuantity ? variant : { ...variant, stockQuantity }
    )
  };
}

function mapValues(record: Record<string, string>, change: (value: string) => string) {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value)]));
}

function priceToCents(price: string) {
  return Math.round(Number(price) * 100);
}

function centsToPrice(cents: number) {
  return cents ? (cents / 100).toFixed(2) : "";
}
