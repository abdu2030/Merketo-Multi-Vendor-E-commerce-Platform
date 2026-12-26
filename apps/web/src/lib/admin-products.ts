import { apiRequest } from "./api";
import { ProductStatus } from "./seller-products";

export type AdminProduct = {
  id: string;
  title: string;
  slug: string;
  description: string;
  priceCents: number;
  currency: string;
  stockQuantity: number;
  status: ProductStatus;
  tags: string[];
  averageRating: number | string;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  store: {
    id: string;
    name: string;
    slug: string;
    /** Null while its seller is still setting it up. */
    openedAt: string | null;
    sellerProfile: {
      user: {
        id: string;
        fullName: string;
        email: string;
      };
    };
  };
  images: Array<{
    id: string;
    url: string;
    publicId?: string | null;
    altText: string | null;
    sortOrder: number;
    createdAt?: string;
  }>;
  optionNames?: string[];
  variants?: Array<{
    id: string;
    optionValues: string[];
    priceDeltaCents: number;
    stockQuantity: number;
  }>;
};

export type ProductDecision = "approve" | "reject";

export function getPendingAdminProducts(accessToken: string) {
  return apiRequest<AdminProduct[]>("/admin/products/pending", {
    token: accessToken
  });
}

export function getAdminProduct(productId: string, accessToken: string) {
  return apiRequest<AdminProduct>(`/admin/products/${productId}`, {
    token: accessToken
  });
}

/** An approval is only for the product as it was seen, because the stall can still change it. */
export function decideAdminProduct({ id, updatedAt }: AdminProduct, decision: ProductDecision, accessToken: string, reason?: string) {
  return apiRequest<AdminProduct>(`/admin/products/${id}/${decision}`, {
    method: "PATCH",
    token: accessToken,
    body: JSON.stringify(decision === "reject" ? { reason } : { seenAt: updatedAt })
  });
}