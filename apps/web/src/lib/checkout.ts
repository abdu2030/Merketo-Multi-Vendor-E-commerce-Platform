import type { CreateAddressInput } from "./addresses";
import { apiRequest } from "./api";
import { requestAsCartOwner } from "./cart-owner";

export type CheckoutSession = {
  sessionId: string;
  url: string | null;
  amountCents: number;
  currency: string;
};

export type CheckoutStatus = {
  status: "processing" | "ordered" | "refunding" | "refunded" | "not_paid";
  /** Only a visitor's order has a linkKey, which opens it without signing in. */
  order: { id: string; orderNumber: string; linkKey: string | null } | null;
};

/** What the page shows. If it isn't right any more, the API says so instead of asking for another amount. */
export type ExpectedPayment = { totalCents: number; arrivals: string[] };

/** How the order is paid for. The discount code has to be the one that the expected total counts with. */
export type PaymentTerms = { discountCode?: string; expected: ExpectedPayment };

export type VisitorCheckoutInput = Omit<CreateAddressInput, "label" | "isDefault"> & PaymentTerms & { email: string; fullName: string };

/** Without a token, this only finds what was paid for from this browser. */
export function getCheckoutStatus(accessToken: string | null, sessionId: string) {
  return requestAsCartOwner<CheckoutStatus>(accessToken, `/checkout/sessions/${encodeURIComponent(sessionId)}`);
}

/** Doesn't merge a visitor's cart first. That could add things to what the buyer has just agreed to pay for. */
export function createCheckoutSession(accessToken: string, addressId: string, terms: PaymentTerms) {
  return apiRequest<CheckoutSession>("/checkout/sessions", {
    method: "POST",
    token: accessToken,
    body: JSON.stringify({ addressId, ...terms })
  });
}

export function createVisitorCheckoutSession(input: VisitorCheckoutInput) {
  return requestAsCartOwner<CheckoutSession>(null, "/checkout/visitor-sessions", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

const TYPED_KEY = "velabro.checkout";
const CODE_KEY = "velabro.discount-code";

/** Kept until this tab closes, so nobody has to type it all again after coming back from the payment page. */
export function keepTypedDetails(details: Record<string, string> | null) {
  try {
    if (details) {
      sessionStorage.setItem(TYPED_KEY, JSON.stringify(details));
    } else {
      sessionStorage.removeItem(TYPED_KEY);
    }
  } catch {
    // This browser keeps nothing for us. They can still type it again.
  }
}

/** Kept until this tab closes too. An empty code forgets it. */
export function keepDiscountCode(code: string) {
  try {
    if (code) {
      sessionStorage.setItem(CODE_KEY, code);
    } else {
      sessionStorage.removeItem(CODE_KEY);
    }
  } catch {
    // They can still type it again.
  }
}

export function readDiscountCode() {
  try {
    return sessionStorage.getItem(CODE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function readTypedDetails(): Record<string, string> {
  try {
    const typed = JSON.parse(sessionStorage.getItem(TYPED_KEY) ?? "{}") as Record<string, unknown>;

    return Object.fromEntries(Object.entries(typed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    return {};
  }
}
