import { apiRequest } from "./api";
import type { NamedStall, StallColor, StallPause } from "./named-stall";
import { SellerApplicationStatus } from "./seller-applications";
import type { StallSetup } from "./stall-setup";

export type StoreStatus = SellerApplicationStatus;

export type SellerStore = NamedStall & {
  id: string;
  sellerProfileId: string;
  description: string;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  deliveryNote: string | null;
  returnsNote: string | null;
  /** Null until the seller sets delivery prices. */
  dispatchDays: number | null;
  pause: StallPause | null;
  status: StoreStatus;
  createdAt: string;
  updatedAt: string;
};

export type SellerProfileSummary = {
  id: string;
  status: StoreStatus;
  bio?: string | null;
  phone?: string | null;
};

export type SellerDashboardOverview = {
  sellerProfile: SellerProfileSummary;
  store: SellerStore | null;
  /** Null once shoppers can visit the stall. */
  setup: StallSetup | null;
  metrics: {
    products: number;
    orderItems: number;
  };
  /** Orders to send, and returns to answer or to give money back for. */
  waiting: { messages: number; orders: number; returns: number };
};

/** An order that your stall still has to send, or the part of it that is still there. */
export type OrderToSend = {
  id: string;
  orderNumber: string;
  placedAt: string;
  /** The last day to send it. Null for orders from before the stall promised one. */
  sendBy: string | null;
  city: string | null;
  isBeingPacked: boolean;
  items: { id: string; productTitle: string; optionLabel: string | null; productImage: string | null; quantity: number }[];
};

export type LowProduct = {
  id: string;
  title: string;
  image: string | null;
  stockQuantity: number;
  /** The options that are low, the lowest first. Empty for a product without options. */
  options: { name: string; stockQuantity: number }[];
};

/** Both lists hold the first 50, and `count` has all of them. */
export type SellerToday = {
  toSend: { count: number; orders: OrderToSend[] };
  /** After your own discounts and refunds, without delivery and tax. */
  sales: { cents: number; currency: string; orders: number; days: DayOfSales[] };
  /** Below zero when buyers got back more than the stall sold since. */
  nextPayout: { day: string; amountCents: number; feeBasisPoints: number; hasAccount: boolean };
  rating: { average: number; reviews: number };
  runningLow: { onSale: number; count: number; products: LowProduct[] };
};

/** A day such as "2026-12-28", on the seller's own calendar. */
export type DayOfSales = { day: string; cents: number };

export type SellerStoreSettings = {
  sellerProfile: SellerProfileSummary;
  store: SellerStore;
};

export type StoreSettingsInput = {
  name?: string;
  description?: string;
  /** For this and everything below, null takes away what was there. */
  phone?: string | null;
  bio?: string | null;
  deliveryNote?: string | null;
  returnsNote?: string | null;
  awningColor?: StallColor;
};

export function getSellerDashboard(accessToken: string) {
  return apiRequest<SellerDashboardOverview>("/seller/dashboard", {
    token: accessToken
  });
}

export function getSellerToday(accessToken: string) {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();

  return apiRequest<SellerToday>(`/seller/today?timeZone=${encodeURIComponent(timeZone)}`, { token: accessToken });
}

export function getStoreSettings(accessToken: string) {
  return apiRequest<SellerStoreSettings>("/seller/store/settings", {
    token: accessToken
  });
}

export function updateStoreSettings(input: StoreSettingsInput, accessToken: string) {
  return apiRequest<SellerStoreSettings>("/seller/store/settings", {
    method: "PATCH",
    token: accessToken,
    body: JSON.stringify(input)
  });
}

/** Closes the stall until that day, or until the seller opens it. Also changes the day of a stall that is closed already. */
export function pauseStall(reopensOn: string | null, accessToken: string) {
  return apiRequest<{ pause: StallPause }>("/seller/store/pause", { method: "PUT", token: accessToken, body: JSON.stringify({ reopensOn }) });
}

export function openStall(accessToken: string) {
  return apiRequest<{ pause: null }>("/seller/store/pause", { method: "DELETE", token: accessToken });
}

export function uploadStallPhoto(file: string, accessToken: string) {
  return apiRequest<{ store: { bannerUrl: string } }>("/seller/uploads/store/banner", {
    method: "POST",
    token: accessToken,
    body: JSON.stringify({ file })
  });
}
