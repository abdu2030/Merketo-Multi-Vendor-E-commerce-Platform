import { COUNT_PROBLEM, findOptionsProblem, isCount, noOptions, OptionsForm, PRICE_PROBLEM, readOptionsForm, readPrice, toVariants } from "@/lib/option-form";
import type { ProductImage, ProductStatus, SellerProductChanges, SellerProductDetail } from "@/lib/seller-products";

/** A photo in the form. Without an id it's still on this device. */
export type FormPhoto = { key: string; id?: string; file?: File; problem?: string; url: string };

/** Everything as typed. */
export type ProductForm = {
  categoryId: string;
  title: string;
  description: string;
  price: string;
  stock: string;
  tags: string;
  options: OptionsForm;
  photos: FormPhoto[];
};

const FEWEST_WORDS = 20;
export const MOST_PHOTOS = 12;

export function toForm(product: SellerProductDetail): ProductForm {
  return {
    categoryId: product.categoryId,
    title: product.title,
    description: product.description,
    price: product.priceCents ? (product.priceCents / 100).toFixed(2) : "",
    stock: String(product.stockQuantity),
    tags: product.tags.join(", "),
    options: product.optionNames.length ? readOptionsForm(product) : noOptions,
    photos: product.images.map(toPhoto)
  };
}

const toPhoto = ({ id, url }: ProductImage): FormPhoto => ({ id, key: id, url });

/** Nobody but the seller sees it, so it can be saved while they type. */
export function isDraft(status: ProductStatus) {
  return status !== "APPROVED" && status !== "PENDING_REVIEW";
}

/** What can't be saved the way it was typed. */
export function findProblems({ options, price, stock, tags, title }: ProductForm) {
  return {
    title: title.trim() ? "" : "Give it a name.",
    price: price.trim() && readPrice(price) === undefined ? PRICE_PROBLEM : "",
    stock: !options.options.length && !isCount(stock) ? COUNT_PROBLEM : "",
    tags: readTags(tags).length > 12 ? "Use up to 12 search words." : "",
    options: findOptionsProblem(options)
  };
}

/** What an administrator needs to see before it can go on sale. */
export function listMissing({ description, options, photos, price, title }: ProductForm) {
  const isPriced = options.options.length ? toVariants(options, readPrice(price) ?? 0, () => null).every(({ priceCents }) => priceCents > 0) : Boolean(readPrice(price));

  return [
    title.trim().length < 3 ? "a name of at least 3 characters" : "",
    photos.length ? "" : "a photo",
    description.trim().length < FEWEST_WORDS ? `a description of at least ${FEWEST_WORDS} characters` : "",
    isPriced ? "" : "a price"
  ].filter(Boolean);
}

/** The changes that can be saved. What still has a problem waits, and so do photos that haven't been sent. */
export function listChanges(form: ProductForm, saved: SellerProductDetail): SellerProductChanges {
  const problems = findProblems(form);
  const changes: SellerProductChanges = {};
  const title = form.title.trim();
  const description = form.description.trim();
  const tags = readTags(form.tags);
  const price = readPrice(form.price) ?? 0;
  const photoIds = form.photos.flatMap(({ id }) => id ?? []);
  const removed = saved.images.filter(({ id }) => !photoIds.includes(id)).map(({ id }) => id);

  if (form.categoryId !== saved.categoryId) changes.categoryId = form.categoryId;
  if (title && title !== saved.title) changes.title = title;
  if (description !== saved.description) changes.description = description;
  if (!problems.tags && tags.join() !== saved.tags.join()) changes.tags = tags;
  if (removed.length) changes.removedPhotoIds = removed;
  if (photoIds.join() !== saved.images.filter(({ id }) => photoIds.includes(id)).map(({ id }) => id).join()) changes.photoOrder = photoIds;

  const hadOptions = saved.optionNames.length > 0;
  const stock = Number(form.stock);

  if (form.options.options.length) {
    if (!problems.options && !problems.price) Object.assign(changes, listOptionChanges(form, price, saved));
    // The options may not be ready yet, but this is still its price.
    else if (!hadOptions && !problems.price && price !== saved.priceCents) changes.priceCents = price;

    return changes;
  }

  if (hadOptions) Object.assign(changes, { optionNames: [], variants: [] });
  if (!problems.price && (hadOptions || price !== saved.priceCents)) changes.priceCents = price;
  if (!problems.stock && (hadOptions || stock !== saved.stockQuantity)) Object.assign(changes, { stockQuantity: stock, stockSeen: saved.stockQuantity });

  return changes;
}

function listOptionChanges(form: ProductForm, priceCents: number, saved: SellerProductDetail): SellerProductChanges {
  const optionNames = form.options.options.map(({ name }) => name.trim());
  const variants = toVariants(form.options, priceCents, (key) => form.photos.find((photo) => photo.key === key)?.id ?? null);
  const describe = (names: string[], choices: SellerProductDetail["variants"] | typeof variants) =>
    JSON.stringify([names, choices.map(({ imageId, optionValues, priceCents, stockQuantity }) => [optionValues, imageId, priceCents, stockQuantity])]);
  const before = new Map(saved.variants.map(({ optionValues, stockQuantity }) => [JSON.stringify(optionValues).toLowerCase(), stockQuantity]));

  if (describe(optionNames, variants) === describe(saved.optionNames, saved.variants)) {
    return {};
  }

  return {
    optionNames,
    // A second option splits what there was. None of the new choices has a number of its own to compare with, so compare all of it.
    ...(optionNames.length === saved.optionNames.length ? {} : { stockSeen: saved.stockQuantity }),
    variants: variants.map(({ stockQuantity, ...variant }) => {
      const seen = before.get(JSON.stringify(variant.optionValues).toLowerCase());

      // Stock that the seller didn't touch is left out, so that saving doesn't undo a sale made in the meantime.
      return stockQuantity === seen ? variant : { ...variant, stockQuantity, stockSeen: seen };
    })
  };
}

/** How many there are left of what was sold while the seller was typing. */
export function describeNewStock(before: SellerProductDetail, now: SellerProductDetail) {
  const old = new Map(before.variants.map(({ id, stockQuantity }) => [id, stockQuantity]));
  const changed = now.variants.filter(({ id, stockQuantity }) => old.has(id) && old.get(id) !== stockQuantity);

  if (changed.length) {
    return ` Left now: ${changed.map(({ optionValues, stockQuantity }) => `${stockQuantity} of ${optionValues.join(", ")}`).join("; ")}.`;
  }

  return before.stockQuantity === now.stockQuantity ? "" : ` There are ${now.stockQuantity} now.`;
}

/** The product as shoppers would see it, with what hasn't been saved yet. */
export function toSheet(form: ProductForm, { currency, id, priceCents: usualCents, sale }: SellerProductDetail) {
  const usualPrice = readPrice(form.price) ?? 0;
  const variants = toVariants(form.options, usualPrice, (key) => key || null).map((variant) => ({ ...variant, id: JSON.stringify(variant.optionValues), stockQuantity: Number(variant.stockQuantity) || 0 }));
  const prices = variants.length ? variants.map(({ priceCents }) => priceCents) : [usualPrice];
  const lessCents = sale?.isOn ? usualCents - sale.priceCents : 0;
  const reduce = (priceCents: number) => ({ priceCents: priceCents - lessCents, oldPriceCents: lessCents ? priceCents : null });

  return {
    currency,
    description: form.description.trim(),
    hasSeveralPrices: new Set(prices).size > 1,
    id,
    images: form.photos.map(({ key, url }, sortOrder) => ({ altText: null, id: key, sortOrder, url })),
    optionNames: variants.length ? form.options.options.filter(({ values }) => values.length).map(({ name }) => name.trim() || "Option") : [],
    ...reduce(Math.min(...prices)),
    saleEndsOn: sale?.isOn ? sale.endsOn : null,
    stockQuantity: variants.length ? variants.reduce((total, { stockQuantity }) => total + stockQuantity, 0) : Number(form.stock) || 0,
    tags: readTags(form.tags),
    title: form.title.trim() || "No name yet",
    variants: variants.map((variant) => ({ ...variant, ...reduce(variant.priceCents) }))
  };
}

/**
 * Brings into the form what changed on the server: stock that was sold, or work from another device. What the seller typed stays.
 * `sent` is the form as it was when the request began. Without anything new, the form stays the very same.
 */
export function mergeSaved(form: ProductForm, sent: ProductForm, before: SellerProductDetail, now: SellerProductDetail): ProductForm {
  const [old, fresh] = [toForm(before), toForm(now)];
  const changes = listChanges(sent, before);
  const problems: Record<string, string> = findProblems(sent);
  const news: Partial<ProductForm> = {};
  const isUntouched = (name: keyof ProductForm, ...sentAs: (keyof SellerProductChanges)[]) => form[name] === sent[name] && !problems[name] && !sentAs.some((change) => change in changes);

  for (const name of ["title", "description", "categoryId", "tags"] as const) {
    if (isUntouched(name, name) && fresh[name] !== old[name]) news[name] = fresh[name];
  }

  const photos = mergePhotos(form.photos, before.images, now.images, !("photoOrder" in changes) && form.photos === sent.photos);
  if (photos.map(({ key }) => key).join() !== form.photos.map(({ key }) => key).join()) news.photos = photos;

  if (![form, sent, old, fresh].some(({ options }) => options.options.length)) {
    // During a sale the price can't be saved, and its field is closed.
    if (now.sale ? fresh.price !== form.price : isUntouched("price", "priceCents") && fresh.price !== old.price) news.price = fresh.price;
    if (isUntouched("stock", "stockQuantity") && fresh.stock !== old.stock) news.stock = fresh.stock;
  } else if (isUntouched("options", "optionNames") && isUntouched("price", "priceCents") && isUntouched("stock", "stockQuantity")) {
    if (JSON.stringify([fresh.options, fresh.price, fresh.stock]) !== JSON.stringify([old.options, old.price, old.stock])) {
      const keyOf = (id: string) => photos.find((photo) => photo.id === id)?.key ?? "";
      const pictured = Object.fromEntries(Object.entries(fresh.options.photos).map(([value, id]) => [value, keyOf(id)]));
      Object.assign(news, { options: { ...fresh.options, photos: pictured }, price: fresh.price, stock: fresh.stock });
    }
  } else {
    // The seller is changing the choices. Only take over the numbers of those they didn't touch.
    const renew = (typed: string, last: string, was?: string, is?: string) => (typed === last && typed === was && is !== undefined ? is : typed);
    const renewAll = (name: "prices" | "stock") =>
      Object.fromEntries(Object.entries(form.options[name]).map(([key, typed]) => [key, renew(typed, sent.options[name][key], old.options[name][key], fresh.options[name][key])]));
    const options = { ...form.options, prices: renewAll("prices"), stock: renewAll("stock") };
    const numbers = { price: renew(form.price, sent.price, old.price, fresh.price), stock: renew(form.stock, sent.stock, old.stock, fresh.stock) };

    if (JSON.stringify(options) !== JSON.stringify(form.options)) news.options = options;
    if (numbers.price !== form.price || numbers.stock !== form.stock) Object.assign(news, numbers);
  }

  return Object.keys(news).length ? { ...form, ...news } : form;
}

/** Photos that were added or removed on another device come and go here too. Ones that haven't been sent yet stay. */
function mergePhotos(photos: FormPhoto[], before: ProductImage[], now: ProductImage[], takesOrder: boolean) {
  const has = (images: ProductImage[], id?: string) => images.some((image) => image.id === id);
  const kept = photos.filter(({ id }) => !id || has(now, id));
  const added = now.filter(({ id }) => !has(before, id) && !kept.some((photo) => photo.id === id)).map(toPhoto);
  const all = [...kept, ...added];
  const place = ({ id }: FormPhoto) => (id ? now.findIndex((image) => image.id === id) : now.length);

  return takesOrder ? all.sort((a, b) => place(a) - place(b)) : all;
}

export function readTags(tags: string) {
  return [...new Set(tags.split(",").map((tag) => tag.trim().toLowerCase()).filter(Boolean))];
}
