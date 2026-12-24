export type MailTemplateKind = "notification" | "welcome";

type EmailRecipient = {
  to: string;
  recipientName: string;
};

export type QueuedEmailJob = EmailRecipient & (
  | {
      kind: "welcome";
    }
  | {
      kind: "notification";
      title: string;
      message: string;
      /** Someone without an account, so without a dashboard to look at. */
      forVisitor?: boolean;
    }
  | {
      kind: "password-reset";
      actionUrl: string;
      expiresInMinutes: number;
    }
  | {
      kind: "email-verification";
      actionUrl: string;
      expiresInHours: number;
    }
  | {
      kind: "seller-decision";
      applicationId: string;
      storeName: string;
      decision: "approved" | "rejected" | "suspended";
      reason?: string;
    }
  | {
      kind: "order-confirmation";
      orderId: string;
      /** Opens the order of someone without an account. */
      linkKey?: string;
      orderNumber: string;
      /** Missing from emails that were already waiting when this was added. */
      items?: string[];
      itemCount: number;
      deliveryCents?: number;
      discount?: { cents: number; code: string };
      taxCents?: number;
      totalCents: number;
      currency: string;
      /** When each stall's parcel arrives, in words. */
      days?: string[];
    }
  | {
      kind: "seller-new-order";
      orderId: string;
      orderNumber: string;
      storeName: string;
      items?: string[];
      itemCount: number;
      deliveryCents?: number;
      discount?: { cents: number; code: string };
      totalCents: number;
      currency: string;
      /** When to send it, in words. */
      days?: string[];
    }
  | {
      kind: "shipping-update";
      orderId: string;
      linkKey?: string;
      orderNumber: string;
      productTitle: string;
      status: "SHIPPED" | "DELIVERED";
      courier?: string;
      trackingNumber?: string;
      /** The courier's own page about this parcel. */
      trackingPage?: string;
    }
  | {
      kind: "order-links";
      /** The newest first. */
      orders: { linkKey: string; orderNumber: string; placedAt: string }[];
    }
  | {
      kind: "back-in-stock";
      productTitle: string;
      productSlug: string;
      storeName: string;
    }
);

export type SendMailOptions = {
  throwOnError?: boolean;
};
