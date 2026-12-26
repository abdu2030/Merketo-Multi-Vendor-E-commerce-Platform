import { apiRequest } from "./api";
import type { OwnSale } from "./sale-prices";

export type ProductStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "ARCHIVED";

export type ProductImage = {
  id: string;
  productId?: string;
  url: string;
  publicId?: string | null;
  altText?: string | null;
  sortOrder: number;
  createdAt?: string;
};

export type ProductVariant = {
  id: string;
  /** One for each of the product's option names, in the same order. */
  optionValues: string[];
  imageId: string | null;
  priceCents: number;
  stockQuantity: number;
};

export type SellerProduct = {
  id: string;
  categoryId: string;
  title: string;
  slug: string;
  description?: string;
  priceCents: number;
  /** The sale that goes on or is planned. */
  sale: OwnSale | null;
  currency: string;
  stockQuantity: number;
  status: ProductStatus;
  tags?: string[];
  images: ProductImage[];
  optionNames?: string[];
  variants?: ProductVariant[];
  category: {
    id: string;
    name: string;
    slug: string;
  };
  createdAt: string;
  updatedAt: string;
};

/** Everything about one product. Only its own page asks for this. */
export type SellerProductDetail = SellerProduct & {
  description: string;
  tags: string[];
  optionNames: string[];
  variants: ProductVariant[];
  /** What an administrator wrote when they turned it down. */
  turnedDownBecause?: string | null;
};

export type VariantInput = {
  optionValues: string[];
  imageId: string | null;
  priceCents: number;
  /** Leave it out to keep it as it is. With a number, say how many there were when it was typed. */
  stockQuantity?: number;
  stockSeen?: number;
};

/** Leave out what hasn't changed. */
export type SellerProductChanges = {
  categoryId?: string;
  title?: string;
  description?: string;
  priceCents?: number;
  stockQuantity?: number;
  stockSeen?: number;
  status?: ProductStatus;
  /** What this page thinks it is now. When that isn't true any more, nothing is saved. */
  statusSeen?: ProductStatus;
  tags?: string[];
  /** These two go together. */
  optionNames?: string[];
  variants?: VariantInput[];
  photoOrder?: string[];
  removedPhotoIds?: string[];
};

/** What a stall has left of one product. */
export type ProductStock = {
  id: string;
  title: string;
  status: ProductStatus;
  stockQuantity: number;
  optionNames: string[];
  images: { url: string }[];
  variants: { id: string; optionValues: string[]; stockQuantity: number }[];
};

let lastSave: Promise<unknown> = Promise.resolve();

const LONGEST_WAIT_MS = 5000;

export function whileSaving<Saved>(save: Promise<Saved>) {
  lastSave = save.catch(() => undefined);

  return save;
}

/** The page that a seller left may still be saving. The next one waits for it, or it would show what was there before. */
export function afterSaving() {
  return Promise.race([lastSave, new Promise((resolve) => setTimeout(resolve, LONGEST_WAIT_MS))]);
}

export type StockChange = { productId: string; variantId?: string; seen: number; stockQuantity: number };

export async function getSellerProducts(accessToken: string) {
  await afterSaving();

  return apiRequest<SellerProduct[]>("/seller/products", {
    token: accessToken
  });
}

export function getSellerProduct(productId: string, accessToken: string) {
  return apiRequest<SellerProductDetail>(`/seller/products/${productId}`, {
    token: accessToken
  });
}

/** Asking twice with the same name gives the same draft, as long as nothing else is in it. */
export function startProductDraft(input: { categoryId: string; title: string }, accessToken: string) {
  return apiRequest<SellerProductDetail>("/seller/products/drafts", { method: "POST", token: accessToken, body: JSON.stringify(input) });
}

export function updateSellerProduct(productId: string, changes: SellerProductChanges, accessToken: string) {
  return apiRequest<SellerProductDetail>(`/seller/products/${productId}`, {
    method: "PATCH",
    token: accessToken,
    body: JSON.stringify(changes)
  });
}

export function deleteProductDraft(productId: string, accessToken: string) {
  return apiRequest<{ id: string }>(`/seller/products/${productId}`, { method: "DELETE", token: accessToken });
}

export async function getStock(accessToken: string) {
  await afterSaving();

  return apiRequest<ProductStock[]>("/seller/products/stock", { token: accessToken });
}

/** Saves all of the numbers or none, and answers with the products that have changed. */
export function changeStock(changes: StockChange[], accessToken: string) {
  return apiRequest<ProductStock[]>("/seller/products/stock", { method: "PATCH", token: accessToken, body: JSON.stringify({ changes }) });
}

export function archiveSellerProduct(productId: string, accessToken: string) {
  return apiRequest<SellerProduct>(`/seller/products/${productId}/archive`, {
    method: "PATCH",
    token: accessToken
  });
}

export function uploadSellerProductImage(productId: string, photo: { file: string; statusSeen: ProductStatus }, accessToken: string) {
  return apiRequest<{ image: ProductImage; status: ProductStatus }>(`/seller/uploads/products/${productId}/images`, {
    method: "POST",
    token: accessToken,
    body: JSON.stringify(photo)
  });
}
