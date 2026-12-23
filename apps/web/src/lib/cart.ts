import { apiRequest } from "./api";

export const CART_UPDATED_EVENT = "marketplace:cart-updated";

export type CartImage = {
  id: string;
  url: string;
  altText: string | null;
  sortOrder: number;
};

export type CartItemValidationIssue = {
  code: string;
  message: string;
};

export type CartItem = {
  id: string;
  quantity: number;
  variantId: string | null;
  /** What the buyer chose, such as "Colour: Blue, Size: 42". */
  optionLabel: string | null;
  lineTotalCents: number;
  createdAt: string;
  updatedAt: string;
  product: {
    id: string;
    title: string;
    slug: string;
    priceCents: number;
    currency: string;
    stockQuantity: number;
    status: string;
    category: {
      id: string;
      name: string;
      slug: string;
    };
    store: {
      id: string;
      name: string;
      slug: string;
    };
    image: CartImage | null;
  };
  pricing: {
    unitPriceCents: number;
    lineTotalCents: number;
    currency: string;
    recalculatedAt: string;
  };
  stock: {
    requestedQuantity: number;
    availableQuantity: number;
    isInStock: boolean;
    hasEnoughStock: boolean;
  };
  validation: {
    isPurchasable: boolean;
    issues: CartItemValidationIssue[];
  };
};

export type CartSummary = {
  id: string;
  userId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  items: CartItem[];
  totals: {
    subtotalCents: number;
    itemCount: number;
    totalQuantity: number;
    invalidItemCount: number;
    hasStockIssues: boolean;
    currency: string | null;
    recalculatedAt: string;
  };
};

/** The header shows how many things are in the cart, so tell it when that changes. */
async function announceCart(request: Promise<CartSummary>) {
  const cart = await request;
  window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: cart.totals.totalQuantity }));

  return cart;
}

export function getCartCount(accessToken: string) {
  return apiRequest<{ totalQuantity: number }>("/cart/count", { token: accessToken });
}

export function addCartItem(accessToken: string, item: { productId: string; variantId?: string; quantity: number }) {
  return announceCart(apiRequest<CartSummary>("/cart/items", {
    method: "POST",
    token: accessToken,
    body: JSON.stringify(item),
  }));
}
export function getCartSummary(accessToken: string) {
  return apiRequest<CartSummary>("/cart/summary", {
    token: accessToken,
  });
}

export function updateCartItem(
  accessToken: string,
  itemId: string,
  quantity: number,
) {
  return announceCart(apiRequest<CartSummary>(`/cart/items/${itemId}`, {
    method: "PATCH",
    token: accessToken,
    body: JSON.stringify({ quantity }),
  }));
}

export function removeCartItem(accessToken: string, itemId: string) {
  return announceCart(apiRequest<CartSummary>(`/cart/items/${itemId}`, {
    method: "DELETE",
    token: accessToken,
  }));
}
