export type MailTemplateKind = "notification" | "welcome";

type EmailRecipient = {
  to: string;
  recipientName: string;
};

/** Money that goes back to a buyer, from one stall's part of an order. */
export type RefundNews = {
  orderId: string;
  orderNumber: string;
  storeName: string;
  by: "BUYER" | "SELLER" | "ADMIN";
  /** What won't be sent any more. */
  items: string[];
  amountCents: number;
  currency: string;
  reason?: string;
};

/** Something that a buyer gives back to a stall, or wants to. */
export type ReturnNews = {
  orderId: string;
  orderNumber: string;
  storeName: string;
  items: string[];
  /** It never arrived, so there is nothing to send back. */
  isMissing?: boolean;
};

/** A conversation between a buyer and a stall. */
export type ChatNews = {
  chatId: string;
  /** Opens the order of someone without an account. */
  linkKey?: string;
  forStall: boolean;
  /** The other side. */
  from: string;
  /** A product, or "order VEL-1048". */
  about: string;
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
      kind: "sign-in-code";
      code: string;
      expiresInMinutes: number;
    }
  | {
      /** An administrator made them one of the support staff. */
      kind: "joined-team";
    }
  | {
      /** The last thing that we send to someone. */
      kind: "account-closed";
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
      /** These two are missing in what was queued before a parcel had one email. */
      storeName?: string;
      items?: string[];
      /** Only in what was queued before that. */
      productTitle?: string;
      status: "SHIPPED" | "DELIVERED";
      /** It was on its way already, and the courier or the number is another one. */
      isCorrection?: boolean;
      courier?: string;
      trackingNumber?: string;
      /** The courier's own page about this parcel. */
      trackingPage?: string;
    }
  | (RefundNews & {
      kind: "order-refund";
      linkKey?: string;
    })
  | (RefundNews & {
      kind: "seller-order-refund";
    })
  | (ReturnNews & {
      kind: "seller-order-return";
      /** HELP_ASKED: the buyer wants the marketplace to decide. The last three are what it decided. */
      news: "ASKED" | "SENT" | "WITHDRAWN" | "HELP_ASKED" | "ACCEPTED" | "REFUSED" | "NO_MORE";
      /** Why, in our words, and then in the buyer's. */
      why: string;
      note?: string;
      /** The courier and the tracking number, when the buyer gave them. */
      parcel?: string;
      /** What never came either, when some of it did. */
      stillMissing?: string[];
      /** What the marketplace told the buyer, and who pays the postage. */
      answer?: string;
      stallPays?: boolean;
    })
  | (ReturnNews & {
      kind: "order-return";
      linkKey?: string;
      by: "SELLER" | "ADMIN";
      /** NO_MORE: they got something back already, and that is all. */
      news: "ACCEPTED" | "REFUSED" | "NO_MORE";
      /** Where to send it, or why not. */
      answer: string;
      stallPays: boolean;
      amountCents: number;
      currency: string;
    })
  | {
      kind: "review-news";
      /** The stall replied to it, or we took it down. */
      news: "REPLIED" | "TAKEN_DOWN";
      /** Missing for a review from before they belonged to an order. */
      orderId?: string;
      linkKey?: string;
      productTitle: string;
      storeName: string;
      /** The reply, or why it is gone. */
      text: string;
    }
  | ({
      /** A buyer or a stall wrote to the other. */
      kind: "chat-message";
      text: string;
    } & ChatNews)
  | ({
      /** An administrator closed a conversation. */
      kind: "chat-closed";
      reason: string;
    } & ChatNews)
  | {
      /** A new stall has everything it needs, so shoppers can visit it. */
      kind: "stall-open";
      storeName: string;
      storeSlug: string;
    }
  | {
      /** A seller changed where their money goes. */
      kind: "payout-account";
      bank: string;
      /** The last characters of the number. */
      ending: string;
    }
  | {
      kind: "payout";
      news: "SENT" | "FAILED";
      payoutId: string;
      /** The Friday that it was for, such as "2027-01-01". */
      day: string;
      amountCents: number;
      currency: string;
      bank?: string;
      ending?: string;
      reference?: string;
      /** Why it didn't get through. */
      reason?: string;
    }
  | {
      /** For administrators. */
      kind: "money-alert";
      /** Money that a buyer can't get back unless a person does something. */
      stuck: { amountCents: number; currency: string; orderNumber?: string; isRefused: boolean }[];
      /** Payments that didn't arrive after all, days after the buyer chose to pay that way. */
      unpaid: { amountCents: number; currency: string }[];
    }
  | {
      /** For administrators. */
      kind: "problem-alert";
      problems: { kind: "REQUEST" | "BACKGROUND" | "PAGE"; place: string; count: number }[];
    }
  | {
      /** For administrators. */
      kind: "database-away";
      since: string;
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
