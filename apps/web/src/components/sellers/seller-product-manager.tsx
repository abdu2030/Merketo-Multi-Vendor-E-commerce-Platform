"use client";

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ChoosablePhoto, findOptionsProblem, hasNewWords, NEW_PHOTO, noOptions, OptionEditor, OptionsForm, readOptionsForm, toOptionsInput } from "@/components/sellers/option-editor";
import { useSeller } from "@/components/sellers/seller-shell";
import { Field } from "@/components/ui/field";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { formatMoney, messageFrom, plural } from "@/lib/format";
import { Category, getCategories } from "@/lib/categories";
import {
  SellerProduct,
  archiveSellerProduct,
  createSellerProduct,
  getSellerProduct,
  getSellerProducts,
  updateSellerProduct,
  uploadSellerProductImage,
} from "@/lib/seller-products";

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
const maxImageFileBytes = 5 * 1024 * 1024;

export function SellerProductManager() {
  const { accessToken } = useAuth();
  const { refresh } = useSeller();
  const [products, setProducts] = useState<SellerProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<SellerProduct | null>(null);
  const [form, setForm] = useState<ProductFormState>(emptyForm);
  const [options, setOptions] = useState<OptionsForm>(noOptions);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [newPhotos, setNewPhotos] = useState<ChoosablePhoto[]>([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function load() {
      if (!accessToken) {
        return;
      }

      setIsLoading(true);
      setError("");

      try {
        const [nextProducts, nextCategories] = await Promise.all([
          getSellerProducts(accessToken),
          getCategories(),
        ]);

        if (!mounted) {
          return;
        }

        setProducts(nextProducts);
        setCategories(nextCategories);
        setForm((current) => ({
          ...current,
          categoryId: current.categoryId || nextCategories[0]?.id || "",
        }));
      } catch (caughtError) {
        if (mounted) {
          setError(
            messageFrom(caughtError, "We couldn’t load your products. Please try again.")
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
  }, [accessToken]);

  useEffect(() => {
    if (isLoading) {
      return;
    }

    const query = new URLSearchParams(window.location.search);
    const productId = query.get("edit");

    if (productId) {
      void beginEdit(productId);
    } else if (query.has("new")) {
      openNew();
    }
    // Only the address the page was opened with matters.
  }, [isLoading]);

  useEffect(() => {
    const photos = imageFiles.map((file, index) => ({ id: NEW_PHOTO + index, url: URL.createObjectURL(file) }));

    setNewPhotos(photos);
    // These ids belonged to the files that were picked before.
    setOptions((current) => ({ ...current, photos: mapValues(current.photos, (id) => (id.startsWith(NEW_PHOTO) ? "" : id)) }));

    return () => photos.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [imageFiles]);

  async function refreshProducts() {
    if (!accessToken) {
      return;
    }

    setProducts(await getSellerProducts(accessToken));
  }

  function updateField(field: keyof ProductFormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function beginEdit(productId: string) {
    if (!accessToken) {
      return;
    }

    setError("");
    setSuccess("");
    const product = await getSellerProduct(productId, accessToken).catch((caughtError: unknown) => {
      setError(messageFrom(caughtError, "We couldn’t open that product. Please try again."));
      return null;
    });

    if (!product) {
      return;
    }

    setSelectedProduct(product);
    setIsFormOpen(true);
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

  function openNew() {
    resetForm();
    setIsFormOpen(true);
  }

  function changesWhatWeChecked() {
    return (
      imageFiles.length > 0 ||
      form.categoryId !== selectedProduct?.categoryId ||
      form.title.trim() !== selectedProduct.title ||
      form.description.trim() !== (selectedProduct.description ?? "") ||
      form.tags !== (selectedProduct.tags?.join(", ") ?? "") ||
      hasNewWords(options, selectedProduct)
    );
  }

  function resetForm() {
    setIsFormOpen(false);
    setSelectedProduct(null);
    setImageFiles([]);
    setError("");
    setSuccess("");
    setOptions(noOptions);
    setForm({
      ...emptyForm,
      categoryId: categories[0]?.id || "",
    });
  }

  function handleImageSelection(files: FileList | null) {
    const selectedFiles = Array.from(files ?? []);
    const invalidFile = selectedFiles.find(
      (file) => !allowedImageTypes.has(file.type) || file.size > maxImageFileBytes,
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

    if (!accessToken) {
      setError("You’ve been signed out. Sign in again to save this.");
      return;
    }

    // Shoppers saw what we approved, so new words or photos are checked again. New stock and prices aren’t.
    const status = form.status !== "KEEP" ? form.status : changesWhatWeChecked() ? "PENDING_REVIEW" : undefined;

    // Stock the seller didn’t touch is left out, so that saving doesn’t undo a sale made in the meantime.
    const stockQuantity = Number(form.stockQuantity);
    const isStockChanged = Boolean(selectedProduct?.optionNames?.length) || stockQuantity !== selectedProduct?.stockQuantity;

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
      const savedProduct = selectedProduct
        ? await updateSellerProduct(selectedProduct.id, isStockChanged ? { ...payload, stockQuantity } : payload, accessToken)
        : await createSellerProduct({ ...payload, stockQuantity }, accessToken);

      const uploadedIds: Record<string, string> = {};

      for (let index = 0; index < imageFiles.length; index += 1) {
        const file = imageFiles[index];

        const { image } = await uploadSellerProductImage(
          savedProduct.id,
          {
            file: await fileToDataUri(file),
            altText: savedProduct.title,
            sortOrder: (savedProduct.images?.length ?? 0) + index,
          },
          accessToken,
        );
        uploadedIds[NEW_PHOTO + index] = image.id;
      }

      if (Object.values(options.photos).some((id) => id in uploadedIds)) {
        const photos = mapValues(options.photos, (id) => uploadedIds[id] ?? id);
        await updateSellerProduct(savedProduct.id, toOptionsInput({ ...options, photos }, priceCents, savedProduct), accessToken);
      }

      await refreshProducts();
      resetForm();
      setSuccess(savedMessages[status ?? "KEEP"]);
      void refresh();
    } catch (caughtError) {
      setError(
        messageFrom(caughtError, "We couldn’t save the product. Please try again.")
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleArchive(productId: string) {
    if (!accessToken) {
      return;
    }

    setError("");
    setSuccess("");

    try {
      await archiveSellerProduct(productId, accessToken);
      await refreshProducts();
      if (selectedProduct?.id === productId) {
        resetForm();
      }
      setSuccess("Archived. Shoppers can’t see it any more.");
      void refresh();
    } catch (caughtError) {
      setError(
        messageFrom(caughtError, "We couldn’t archive the product. Please try again.")
      );
    }
  }

  if (isLoading) {
    return (
      <>
        <PageHead title="Products" />
        <Loading>Loading your products...</Loading>
      </>
    );
  }

  if (isFormOpen) {
    const field = (name: keyof ProductFormState) => ({
      className: "field",
      name,
      onChange: (event: { target: { value: string } }) => updateField(name, event.target.value),
      value: form[name]
    });

    return (
      <>
        <button className="py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" onClick={resetForm} type="button">
          Your products
        </button>
        <h1 className="mt-2 break-words text-4xl lg:text-5xl">{selectedProduct ? selectedProduct.title : "Add a product"}</h1>
        {selectedProduct?.images.length ? (
          <div className="mt-6 flex flex-wrap gap-2.5">
            {selectedProduct.images.map((image) => (
              <Photo alt={image.altText ?? selectedProduct.title} className="h-[84px] w-[84px]" key={image.id} src={image.url} />
            ))}
          </div>
        ) : null}
        <form className="mt-7 grid max-w-2xl gap-5" onSubmit={handleSubmit}>
          <Field label="Name">
            <input {...field("title")} placeholder="Speckled Cobalt Tumbler" />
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
            label={selectedProduct?.images.length ? "Add more photos" : "Photos"}
          >
            <input
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="field h-auto py-2 file:mr-4 file:h-8 file:cursor-pointer file:rounded file:border-0 file:bg-linen file:px-3 file:font-semibold file:text-ink"
              multiple
              onChange={(event) => handleImageSelection(event.target.files)}
              type="file"
            />
          </Field>
          <OptionEditor form={options} onChange={setOptions} photos={[...(selectedProduct?.images ?? []), ...newPhotos]} usualPrice={form.price} />
          <Field hint="Separate them with commas. Shoppers can search for these." label="Search words (optional)">
            <input {...field("tags")} placeholder="mug, ceramic, gift" />
          </Field>
          <Field
            hint={selectedProduct?.status === "APPROVED" ? "If you change the words, category or photos, we check it again first." : undefined}
            label="When you save"
          >
            <select {...field("status")}>
              {selectedProduct?.status === "APPROVED" ? <option value="KEEP">Keep it on sale</option> : null}
              <option value="DRAFT">{selectedProduct?.status === "APPROVED" ? "Take it off sale and keep a draft" : "Keep it as a draft"}</option>
              {selectedProduct?.status === "APPROVED" ? null : <option value="PENDING_REVIEW">Send it for review</option>}
            </select>
          </Field>
          {error ? <Notice>{error}</Notice> : null}
          <div className="flex flex-wrap items-center gap-6">
            <button className="btn" disabled={isSaving} type="submit">
              {isSaving ? "Saving..." : selectedProduct ? "Save changes" : "Save product"}
            </button>
            <button className="link" disabled={isSaving} onClick={resetForm} type="button">
              Cancel
            </button>
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <PageHead
        actions={
          <button className="btn btn-small" onClick={openNew} type="button">
            Add a product
          </button>
        }
        title="Products"
      />
      {error ? <Notice className="mt-6">{error}</Notice> : null}
      {success ? (
        <Notice className="mt-6" tone="good">
          {success}
        </Notice>
      ) : null}

      {products.length ? (
        <ul className="mt-6 border-b border-line">
          {products.map((product) => (
            <li
              className="grid grid-cols-[60px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-t border-line py-3.5 md:grid-cols-[60px_minmax(0,1fr)_130px_100px_90px_130px]"
              key={product.id}
            >
              <Photo alt="" className="row-span-2 h-[60px] w-[60px] self-start md:row-span-1" src={product.images?.[0]?.url} />
              <div className="min-w-0">
                <h2 className="truncate font-sans text-base font-medium tracking-normal">{product.title}</h2>
                <p className="truncate text-sm text-muted">{product.category.name}</p>
              </div>
              <div className="col-start-2 flex flex-wrap items-center gap-x-5 gap-y-1 md:contents">
                <StatusText label={product.status === "APPROVED" ? "On sale" : undefined} status={product.status} />
                <span className={product.stockQuantity ? "" : "font-semibold text-tomato"}>
                  {product.stockQuantity ? `${product.stockQuantity} left` : "Sold out"}
                </span>
                <span className="font-semibold">{formatMoney(product.priceCents, product.currency)}</span>
                <span className="flex gap-4 md:justify-end">
                  <button aria-label={`Edit ${product.title}`} className="link py-2 text-sm" onClick={() => void beginEdit(product.id)} type="button">
                    Edit
                  </button>
                  {product.status !== "ARCHIVED" ? (
                    <button
                      aria-label={`Archive ${product.title}`}
                      className="link py-2 text-sm"
                      onClick={() => void handleArchive(product.id)}
                      type="button"
                    >
                      Archive
                    </button>
                  ) : null}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : error ? null : (
        <div className="mt-6">
          <Empty
            action={
              <button className="btn" onClick={openNew} type="button">
                Add a product
              </button>
            }
            title="Add your first product"
          >
            You need a photo, a price and a few words about it. We check it before it goes on sale.
          </Empty>
        </div>
      )}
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

function mapValues(record: Record<string, string>, change: (value: string) => string) {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value)]));
}

function priceToCents(price: string) {
  return Math.round(Number(price) * 100);
}

function centsToPrice(cents: number) {
  return (cents / 100).toFixed(2);
}

function fileToDataUri(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("We couldn’t read that photo. Try another one."));
    reader.readAsDataURL(file);
  });
}


