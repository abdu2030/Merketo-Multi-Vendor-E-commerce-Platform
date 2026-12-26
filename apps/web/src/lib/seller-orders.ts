import type { DeliveryAddress } from "./addresses";
import { apiRequest } from "./api";
import type { MoneyLeft, Refund } from "./refunds";

export type SellerFulfillmentStatus = "PENDING" | "PAID" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED";

export type SellerOrderItem = {
  id: string;
  productId: string;
  productTitle: string;
  /** What the buyer chose, such as "Colour: Blue, Size: 42". */
  optionLabel: string | null;
  productImage: string | null;
  unitPriceCents: number;
  quantity: number;
  totalCents: number;
  sellerFulfillmentStatus: SellerFulfillmentStatus;
  courier: string | null;
  trackingNumber: string | null;
  /** When each step began. Null for a step that was skipped, or that hasn't come yet. */
  packingAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
  product: {
    id: string;
    slug: string;
    status: string;
  };
  order: {
    id: string;
    orderNumber: string;
    status: string;
    placedAt: string;
  };
  /** Paid once for everything your stall sends with this order. Null when you had no delivery prices yet. */
  delivery: { priceCents: number; sendBy: string } | null;
  /** For everything your stall sells in this order. */
  left: MoneyLeft;
  refunds: Omit<Refund, "storeId">[];
  /** What your own code took off this order, once for everything in it. */
  discount: { cents: number; code: string } | null;
  /** What they and you wrote to each other about the order. Null until someone does. */
  chatId: string | null;
  buyer: {
    /** Null for someone who bought without an account. */
    id: string | null;
    fullName: string;
    email: string;
  };
  /** Null once the parcel has arrived, or was cancelled. */
  shippingAddress: DeliveryAddress | null;
  payment: {
    id: string;
    status: string;
    amountCents: number;
    currency: string;
    provider: string;
  } | null;
};

export type SellerOrdersResponse = {
  store: {
    id: string;
    name: string;
    slug: string;
  };
  items: SellerOrderItem[];
  /** The couriers whose parcels a buyer can follow from the order. */
  couriers: string[];
  metrics: {
    orderItems: number;
    orders: number;
    totalQuantity: number;
    totalCents: number;
    currency: string;
  };
};

export function needsSending({ sellerFulfillmentStatus: status }: SellerOrderItem) {
  return status === "PAID" || status === "PROCESSING";
}

export function getSellerOrders(accessToken: string) {
  return apiRequest<SellerOrdersResponse>("/seller/orders", { token: accessToken });
}

export type SellerOrderFulfillmentInput = {
  status: SellerFulfillmentStatus;
  courier?: string;
  trackingNumber?: string;
};

export function updateSellerOrderFulfillment(
  accessToken: string,
  itemId: string,
  input: SellerOrderFulfillmentInput,
) {
  return apiRequest<SellerOrderItem>(`/seller/orders/${itemId}/fulfillment`, {
    method: "PATCH",
    token: accessToken,
    body: JSON.stringify(input),
  });
}
