import { keepCartKey, requestAsCartOwner } from "./cart-owner";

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
  /** Null when a visitor hasn't added anything yet. */
  id: string | null;
  userId: string | null;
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

// Everything below takes an access token, or null for a visitor.

/** The header shows how many things are in the cart, so tell it when that changes. */
async function announceCart(request: Promise<CartSummary>) {
  const cart = await request;
  window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: cart.totals.totalQuantity }));

  return cart;
}

export function getCartCount(accessToken: string | null) {
  return requestAsCartOwner<{ totalQuantity: number }>(accessToken, "/cart/count");
}

let lastAdded: Promise<unknown> = Promise.resolve();

export function addCartItem(accessToken: string | null, item: { productId: string; variantId?: string; quantity: number }) {
  // One after the other. A visitor who adds two things quickly would otherwise start two carts.
  const added = lastAdded.then(async () => {
    const { visitorKey, ...cart } = await requestAsCartOwner<CartSummary & { visitorKey?: string }>(accessToken, "/cart/items", {
      method: "POST",
      body: JSON.stringify(item),
    });

    if (visitorKey) {
      keepCartKey(visitorKey);
    }

    return cart;
  });

  lastAdded = added.catch(() => undefined);

  return announceCart(added);
}

export function getCartSummary(accessToken: string | null) {
  return requestAsCartOwner<CartSummary>(accessToken, "/cart/summary");
}

/** For when something other than the shopper changed the cart, such as an order taking its things out. */
export async function recountCart(accessToken: string | null) {
  await announceCart(getCartSummary(accessToken)).catch(() => undefined);
}

export function updateCartItem(
  accessToken: string | null,
  itemId: string,
  quantity: number,
) {
  return announceCart(requestAsCartOwner<CartSummary>(accessToken, `/cart/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify({ quantity }),
  }));
}

export function removeCartItem(accessToken: string | null, itemId: string) {
  return announceCart(requestAsCartOwner<CartSummary>(accessToken, `/cart/items/${itemId}`, {
    method: "DELETE",
  }));
}
