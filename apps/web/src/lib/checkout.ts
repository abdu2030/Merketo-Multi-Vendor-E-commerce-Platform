import { apiRequest } from "./api";

export type CheckoutSession = {
  sessionId: string;
  url: string | null;
  amountCents: number;
  currency: string;
  addressId: string;
};

export type CheckoutStatus = {
  status: "processing" | "ordered" | "refunding" | "refunded" | "not_paid";
  order: { id: string; orderNumber: string } | null;
};

export function getCheckoutStatus(accessToken: string, sessionId: string) {
  return apiRequest<CheckoutStatus>(`/checkout/sessions/${encodeURIComponent(sessionId)}`, { token: accessToken });
}

export function createCheckoutSession(accessToken: string, addressId: string) {
  return apiRequest<CheckoutSession>("/checkout/sessions", {
    method: "POST",
    token: accessToken,
    body: JSON.stringify({ addressId })
  });
}
