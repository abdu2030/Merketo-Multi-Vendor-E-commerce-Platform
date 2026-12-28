import type { DeliveryAddress } from "./addresses";
import { apiRequest } from "./api";
import type { NamedStall } from "./named-stall";
import type { Refund } from "./refunds";
import type { OrderReturn, Returnable } from "./returns";
import type { OwnReview } from "./reviews";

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

/** An order, for whoever may see it. */
export type OrderDetail = Omit<BuyerOrderSummary, "previewItems"> & {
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
  /** What the buyer gives back, or asked to. The oldest first. */
  returns: OrderReturn[];
  /** What the buyer can still return to each stall. */
  returnable: Returnable[];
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
    /** When it should be there. Null before it has left, and when the stall promised no days. */
    expected: { from: string; to: string; isLate: boolean } | null;
    deliveredAt: string | null;
    product: {
      id: string;
      slug: string;
      status: string;
    };
    store: NamedStall & { id: string };
  }>;
};

export type BuyerOrderDetail = OrderDetail & {
  /** For the receipt. */
  buyerName: string | null;
  /** What they and the stalls wrote to each other about it. */
  chats: { id: string; storeId: string }[];
  /** What the buyer wrote about these things. */
  reviews: OwnReview[];
  /** What the buyer can review now, and whether it was bought in a size. */
  reviewable: { itemId: string; asksFit: boolean }[];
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

/** An order of someone with an account, or of whoever has the link from its emails. */
export type OrderAccess = {
  key: OrderKey;
  /** Its page on this site. */
  page: string;
  path: string;
  token?: string | null;
};

export type OrderKey = { orderId: string } | { linkKey: string };

export const orderInAccount = (token: string | null, orderId: string): OrderAccess => ({
  key: { orderId },
  page: `/dashboard/orders/${orderId}`,
  path: `/orders/${orderId}`,
  token
});

/** The key is the secret part of the link in a visitor's emails. */
export const orderWithLink = (linkKey: string): OrderAccess => ({
  key: { linkKey },
  page: `/orders/${encodeURIComponent(linkKey)}`,
  path: `/visitor-orders/${encodeURIComponent(linkKey)}`
});

/** Also when the money went back later. */
export const wasPaid = ({ payment }: OrderDetail) => payment?.status === "PAID" || payment?.status === "REFUNDED";

export function getOrder({ path, token }: OrderAccess) {
  return apiRequest<BuyerOrderDetail>(path, { token });
}

/** Changes the order, and gives it back as it is now. */
export function changeOrder<Answer = BuyerOrderDetail>({ path, token }: OrderAccess, change: string, body: object = {}) {
  return apiRequest<Answer>(`${path}/${change}`, { method: "POST", token, body: JSON.stringify(body) });
}

export function cancelOrder(access: OrderAccess, { amountCents, storeId }: Cancellable) {
  return changeOrder(access, "cancel", { amountCents, storeId });
}

/** Emails someone without an account the links to their orders. The answer doesn't tell whether there are any. */
export function sendOrderLinks(email: string) {
  return apiRequest<{ accepted: boolean }>("/visitor-orders/links", {
    method: "POST",
    body: JSON.stringify({ email })
  });
}
