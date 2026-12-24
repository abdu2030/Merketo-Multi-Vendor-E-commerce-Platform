import type { DeliveryAddress } from "./addresses";
import { apiRequest } from "./api";
import type { Refund } from "./refunds";

export type OrderStatus = "PENDING" | "PAID" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED";

export type OrderTotals = {
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
  currency: string;
};

export type OrderPayment = {
  id: string;
  provider: string;
  providerRef?: string;
  amountCents: number;
  currency: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
} | null;

export type OrderPreviewItem = {
  id: string;
  productTitle: string;
  productImage: string | null;
  quantity: number;
  totalCents: number;
  store: {
    id: string;
    name: string;
    slug: string;
  };
};

export type BuyerOrderSummary = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  totals: OrderTotals;
  placedAt: string;
  createdAt: string;
  itemCount: number;
  previewItems: OrderPreviewItem[];
  payment: OrderPayment;
};

export type BuyerOrderDetail = Omit<BuyerOrderSummary, "previewItems"> & {
  /** What the buyer typed to get the discount. */
  discountCode: string | null;
  /** The percentage behind the tax, in hundredths of a percent. Null when there was none. */
  taxBasisPoints: number | null;
  /** The label is what the buyer calls an address in their account. */
  shippingAddress: (DeliveryAddress & { label?: string }) | null;
  /** What each stall promised. Stalls without delivery prices promised nothing. */
  deliveries: { storeId: string; priceCents: number; sendBy: string; arrivesFrom: string; arrivesTo: string }[];
  /** What the buyer already got back, or is owed. The oldest first. */
  refunds: Refund[];
  /** The stalls where something can still be cancelled, and what the buyer gets back for it. */
  cancellable: Cancellable[];
  updatedAt: string;
  items: Array<{
    id: string;
    productId: string;
    productTitle: string;
    /** What the buyer chose, such as "Colour: Blue, Size: 42". */
    optionLabel: string | null;
    productImage: string | null;
    unitPriceCents: number;
    quantity: number;
    totalCents: number;
    sellerFulfillmentStatus: OrderStatus;
    courier: string | null;
    trackingNumber: string | null;
    /** The courier's own page about this parcel. Null while it is at the stall, and for couriers we don't know. */
    trackingPage: string | null;
    /** When each step began. Null for a step that was skipped, or that hasn't come yet. */
    packingAt: string | null;
    sentAt: string | null;
    deliveredAt: string | null;
    product: {
      id: string;
      slug: string;
      status: string;
    };
    store: {
      id: string;
      name: string;
      slug: string;
    };
  }>;
};

export type Cancellable = { storeId: string; amountCents: number; itemIds: string[] };

export type BuyerOrdersResponse = {
  orders: BuyerOrderSummary[];
  total: number;
};

export function getBuyerOrders(accessToken: string) {
  return apiRequest<BuyerOrdersResponse>("/orders", {
    token: accessToken,
  });
}

/** The key is the secret part of the link in a visitor's emails. */
export function getVisitorOrder(linkKey: string) {
  return apiRequest<BuyerOrderDetail>(`/visitor-orders/${encodeURIComponent(linkKey)}`);
}

const cancel = ({ amountCents, storeId }: Cancellable) => ({ method: "POST", body: JSON.stringify({ amountCents, storeId }) });

export function cancelVisitorOrder(linkKey: string, offer: Cancellable) {
  return apiRequest<BuyerOrderDetail>(`/visitor-orders/${encodeURIComponent(linkKey)}/cancel`, cancel(offer));
}

export function cancelBuyerOrder(accessToken: string, orderId: string, offer: Cancellable) {
  return apiRequest<BuyerOrderDetail>(`/orders/${orderId}/cancel`, { ...cancel(offer), token: accessToken });
}

/** Emails someone without an account the links to their orders. The answer doesn't tell whether there are any. */
export function sendOrderLinks(email: string) {
  return apiRequest<{ accepted: boolean }>("/visitor-orders/links", {
    method: "POST",
    body: JSON.stringify({ email })
  });
}

export function getBuyerOrder(accessToken: string, orderId: string) {
  return apiRequest<BuyerOrderDetail>(`/orders/${orderId}`, {
    token: accessToken,
  });
}
