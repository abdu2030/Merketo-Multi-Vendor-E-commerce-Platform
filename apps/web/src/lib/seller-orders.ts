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

export function hasLeftStall(status: SellerFulfillmentStatus) {
  return status === "SHIPPED" || status === "DELIVERED";
}

function groupBy(items: SellerOrderItem[], keyOf: (item: SellerOrderItem) => string) {
  const groups = new Map<string, SellerOrderItem[]>();

  for (const item of items) {
    groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  }

  return [...groups.values()];
}

/** What your stall sells in each order. The things in one order stay together. */
export function groupByOrder(items: SellerOrderItem[]) {
  return groupBy(items, ({ order }) => order.id);
}

/** What goes together, out of one order. Everything that is still at the stall most likely leaves in one parcel. */
export function groupByParcel(items: SellerOrderItem[]) {
  return groupBy(items, (item) => (needsSending(item) ? "" : [item.sellerFulfillmentStatus, item.courier, item.trackingNumber].join("|")));
}

export type PackingSlip = {
  items: SellerOrderItem[];
  /** What the buyer bought from this stall in the same order, and gets in another parcel. */
  separately: SellerOrderItem[];
};

/** A slip for everything that still has to be sent, or for one order. One that is on its way already can be printed again. */
export function toPackingSlips(items: SellerOrderItem[], orderId?: string): PackingSlip[] {
  return groupByOrder(items)
    .filter(([{ order }]) => !orderId || order.id === orderId)
    .flatMap((ordered) => {
      const parcels = groupByParcel(ordered);
      const toSend = parcels.filter(([item]) => needsSending(item));
      const onTheWay = orderId ? parcels.filter(([item]) => item.sellerFulfillmentStatus === "SHIPPED") : [];

      return (toSend.length ? toSend : onTheWay).map((parcel) => ({
        items: parcel,
        separately: ordered.filter((item) => !parcel.includes(item) && (needsSending(item) || hasLeftStall(item.sellerFulfillmentStatus)))
      }));
    })
    .sort((a, b) => dueDay(a).localeCompare(dueDay(b)));
}

const dueDay = ({ items: [{ delivery, order }] }: PackingSlip) => delivery?.sendBy ?? order.placedAt.slice(0, 10);

export function getSellerOrders(accessToken: string) {
  return apiRequest<SellerOrdersResponse>("/seller/orders", { token: accessToken });
}

export type ParcelInput = {
  /** What goes together. */
  itemIds: string[];
  status: SellerFulfillmentStatus;
  courier: string;
  trackingNumber: string;
};

/** Moves a whole parcel. The buyer gets one email when it leaves, and one when it has arrived. */
export function updateParcel(accessToken: string, orderId: string, input: ParcelInput) {
  return apiRequest<{ items: SellerOrderItem[] }>(`/seller/orders/${orderId}/parcel`, {
    method: "PATCH",
    token: accessToken,
    body: JSON.stringify(input)
  });
}
