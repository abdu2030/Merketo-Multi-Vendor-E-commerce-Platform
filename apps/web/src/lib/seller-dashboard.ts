import { apiRequest } from "./api";
import { SellerApplicationStatus } from "./seller-applications";

export type StoreStatus = SellerApplicationStatus;

export type SellerStore = {
  id: string;
  sellerProfileId: string;
  name: string;
  slug: string;
  description: string;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  deliveryNote: string | null;
  returnsNote: string | null;
  /** Null until the seller sets delivery prices. */
  dispatchDays: number | null;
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
  metrics: {
    products: number;
    orderItems: number;
  };
};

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
};

export function getSellerDashboard(accessToken: string) {
  return apiRequest<SellerDashboardOverview>("/seller/dashboard", {
    token: accessToken
  });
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

export function uploadStallPhoto(file: string, accessToken: string) {
  return apiRequest<{ store: { bannerUrl: string } }>("/seller/uploads/store/banner", {
    method: "POST",
    token: accessToken,
    body: JSON.stringify({ file })
  });
}
