import { apiRequest } from "./api";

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

export type SellerProductInput = {
  categoryId: string;
  title: string;
  description: string;
  priceCents: number;
  currency?: string;
  stockQuantity: number;
  status?: ProductStatus;
  tags?: string[];
  /** Send both of these together. Leave out a stock number or a photo to keep it as it is. */
  optionNames?: string[];
  variants?: Array<{ optionValues: string[]; imageId?: string | null; priceCents: number; stockQuantity?: number }>;
};

export type ProductImageUploadInput = {
  file: string;
  altText?: string;
  sortOrder?: number;
};

export function getSellerProducts(accessToken: string) {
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

export function updateSellerProduct(
  productId: string,
  input: Partial<SellerProductInput>,
  accessToken: string
) {
  return apiRequest<SellerProductDetail>(`/seller/products/${productId}`, {
    method: "PATCH",
    token: accessToken,
    body: JSON.stringify(input)
  });
}

export function archiveSellerProduct(productId: string, accessToken: string) {
  return apiRequest<SellerProduct>(`/seller/products/${productId}/archive`, {
    method: "PATCH",
    token: accessToken
  });
}

export function uploadSellerProductImage(
  productId: string,
  input: ProductImageUploadInput,
  accessToken: string
) {
  return apiRequest<{ image: ProductImage; upload: { url: string; publicId: string } }>(
    `/seller/uploads/products/${productId}/images`,
    {
      method: "POST",
      token: accessToken,
      body: JSON.stringify(input)
    }
  );
}
