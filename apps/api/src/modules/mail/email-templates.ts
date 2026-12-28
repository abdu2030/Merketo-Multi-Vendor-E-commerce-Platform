import { describeDays } from "../delivery/delivery";
import { SEND_DAYS } from "../returns/what-can-come-back";
import type { QueuedEmailJob, RefundNews } from "./mail.types";

export type EmailTemplate = {
  subject: string;
  text: string;
  html: string;
};

type WelcomeEmailInput = {
  recipientName: string;
  marketplaceUrl: string;
};

type NotificationEmailInput = {
  recipientName: string;
  title: string;
  message: string;
  dashboardUrl: string;
  /** Where to send someone without an account, who has no dashboard. */
  visitorUrl?: string;
};

type PasswordResetEmailInput = {
  recipientName: string;
  resetUrl: string;
  expiresInMinutes: number;
};

type EmailVerificationEmailInput = {
  recipientName: string;
  verificationUrl: string;
  expiresInHours: number;
};

type SellerDecisionEmailInput = {
  recipientName: string;
  storeName: string;
  decision: "approved" | "rejected" | "suspended";
  reason?: string;
  sellerDashboardUrl: string;
};

/** Why someone without an account gets our emails. */
const BOUGHT_SOMETHING = "You received this email because you bought something on Velabro.";

type OrderEmailInput = {
  recipientName: string;
  orderNumber: string;
  /** One line for each thing that was bought, such as "2 × Test Shoes (Size: 42)". */
  items?: string[];
  itemCount: number;
  /** The part of the total that pays for delivery. */
  deliveryCents?: number;
  /** What a discount code took off. It is no longer in the total. */
  discount?: { cents: number; code: string };
  /** Already in the total. Only for the buyer, because the marketplace keeps it. */
  taxCents?: number;
  totalCents: number;
  currency: string;
  /** What happens next, such as "Fern & Clay: arrives 28 to 30 December". */
  days?: string[];
  orderUrl: string;
  /** Bought without an account, so the link opens the order for whoever has it. */
  forVisitor?: boolean;
};

type SellerNewOrderEmailInput = OrderEmailInput & {
  storeName: string;
};

type EmailLink = { label: string; url: string };

type ShippingUpdateEmailInput = {
  recipientName: string;
  orderNumber: string;
  storeName?: string;
  items: string[];
  status: "SHIPPED" | "DELIVERED";
  isCorrection?: boolean;
  courier?: string;
  trackingNumber?: string;
  trackingPage?: string;
  orderUrl: string;
  forVisitor?: boolean;
};

type BackInStockEmailInput = {
  recipientName: string;
  productTitle: string;
  storeName: string;
  productUrl: string;
};

export function renderWelcomeEmail(input: WelcomeEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = "Welcome to Velabro";
  const text = [
    `Hi ${name},`,
    "",
    "Welcome to Velabro. Your marketplace account is ready.",
    "Discover products from independent sellers or start building your own storefront.",
    "",
    `Explore Velabro: ${input.marketplaceUrl}`,
    "",
    "The Velabro team"
  ].join("\n");

  return {
    subject,
    text,
    html: emailLayout({
      preheader: "Your Velabro marketplace account is ready.",
      heading: `Hi ${name},`,
      body: [
        "Your marketplace account is ready.",
        "Discover products from independent sellers or start building your own storefront."
      ],
      actionLabel: "Explore Velabro",
      actionUrl: input.marketplaceUrl
    })
  };
}

export function renderNotificationEmail(input: NotificationEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const title = input.title.trim() || "New notification";
  const message = input.message.trim();
  const text = [
    `Hi ${name},`,
    "",
    title,
    message,
    "",
    input.visitorUrl ? `Go to Velabro: ${input.visitorUrl}` : `Open your dashboard: ${input.dashboardUrl}`,
    "",
    "The Velabro team"
  ].join("\n");

  return {
    subject: title,
    text,
    html: emailLayout({
      preheader: message || title,
      heading: title,
      greeting: `Hi ${name},`,
      body: message ? [message] : [],
      actionLabel: input.visitorUrl ? "Go to Velabro" : "Open dashboard",
      actionUrl: input.visitorUrl ?? input.dashboardUrl,
      reason: input.visitorUrl ? BOUGHT_SOMETHING : undefined
    })
  };
}


export function renderPasswordResetEmail(input: PasswordResetEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = "Reset your Velabro password";
  const body = [
    `Use this link to reset your password. It expires in ${input.expiresInMinutes} minutes.`,
    "If you did not request a password reset, you can ignore this email."
  ];

  return {
    subject,
    text: buildText(name, subject, body, "Reset password", input.resetUrl),
    html: emailLayout({
      preheader: `Your password reset link expires in ${input.expiresInMinutes} minutes.`,
      heading: "Reset your password",
      greeting: `Hi ${name},`,
      body,
      actionLabel: "Reset password",
      actionUrl: input.resetUrl
    })
  };
}

/** Only support staff sign in with one. */
export function renderSignInCodeEmail(input: Extract<QueuedEmailJob, { kind: "sign-in-code" }> & { resetUrl: string }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = "Your code to sign in to Velabro";
  const body = [
    `Your code is ${input.code}. It works once, for ${input.expiresInMinutes} minutes. Nobody at Velabro ever asks you for it.`,
    "If you aren’t signing in right now, someone else knows your password. Choose a new one."
  ];

  return {
    subject,
    text: buildText(name, subject, body, "Choose a new password", input.resetUrl),
    html: emailLayout({ preheader: body[0], heading: subject, greeting: `Hi ${name},`, body, actionLabel: "Choose a new password", actionUrl: input.resetUrl })
  };
}

export function renderJoinedTeamEmail(input: Extract<QueuedEmailJob, { kind: "joined-team" }> & { signInUrl: string }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = "You help buyers at Velabro now";
  const body = [
    "You can look up every order, and read the conversations that someone reported or that belong to a return we decide about. We keep a record of who reads which conversation.",
    "You are signed out everywhere. Each time you sign in, we email you a code to type after your password."
  ];

  return {
    subject,
    text: buildText(name, subject, body, "Sign in", input.signInUrl),
    html: emailLayout({ preheader: body[0], heading: subject, greeting: `Hi ${name},`, body, actionLabel: "Sign in", actionUrl: input.signInUrl })
  };
}

export function renderEmailVerificationEmail(input: EmailVerificationEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = "Verify your Velabro email";
  const body = [
    `Use this link to verify your email address. It expires in ${input.expiresInHours} hours.`,
    "If you did not create a Velabro account, you can ignore this email."
  ];

  return {
    subject,
    text: buildText(name, subject, body, "Verify email", input.verificationUrl),
    html: emailLayout({
      preheader: `Your email verification link expires in ${input.expiresInHours} hours.`,
      heading: "Verify your email",
      greeting: `Hi ${name},`,
      body,
      actionLabel: "Verify email",
      actionUrl: input.verificationUrl
    })
  };
}

export function renderSellerDecisionEmail(input: SellerDecisionEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const decisionCopy = {
    approved: {
      subject: `Your ${input.storeName} seller application was approved`,
      heading: "Your application is accepted",
      message: `${input.storeName} is approved. The page of your stall shows what’s left before shoppers can visit it.`
    },
    rejected: {
      subject: `Update on your ${input.storeName} seller application`,
      heading: "Your application needs attention",
      message: `${input.storeName} was not approved at this time.`
    },
    suspended: {
      subject: `${input.storeName} seller access was suspended`,
      heading: "Your seller access is suspended",
      message: `${input.storeName} cannot currently sell on Velabro.`
    }
  }[input.decision];
  const body = [decisionCopy.message];

  if (input.reason?.trim()) {
    body.push(`Reason: ${input.reason.trim()}`);
  }

  return {
    subject: decisionCopy.subject,
    text: buildText(name, decisionCopy.heading, body, "Open seller dashboard", input.sellerDashboardUrl),
    html: emailLayout({
      preheader: decisionCopy.message,
      heading: decisionCopy.heading,
      greeting: `Hi ${name},`,
      body,
      actionLabel: "Open seller dashboard",
      actionUrl: input.sellerDashboardUrl
    })
  };
}

export function renderOrderConfirmationEmail(input: OrderEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = `Order ${input.orderNumber} confirmed`;
  const body = [
    "Your payment was successful and your order is now being prepared.",
    ...(input.items ?? []),
    describeTotal(input),
    ...(input.days ?? []),
    ...(input.forVisitor ? ["Keep this email. Its link opens your order without signing in, for anyone who has it."] : [])
  ];

  return {
    subject,
    text: buildText(name, subject, body, "View order", input.orderUrl),
    html: emailLayout({
      preheader: `We received order ${input.orderNumber}.`,
      heading: `Thanks for your order, ${name}`,
      body,
      actionLabel: "View order",
      actionUrl: input.orderUrl,
      reason: input.forVisitor ? BOUGHT_SOMETHING : undefined
    })
  };
}

export function renderSellerNewOrderEmail(input: SellerNewOrderEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = `New order ${input.orderNumber} for ${input.storeName}`;
  const body = [
    "A customer has paid for items from your store. Review the order and begin fulfillment.",
    ...(input.items ?? []),
    describeTotal(input),
    ...(input.days ?? [])
  ];

  return {
    subject,
    text: buildText(name, subject, body, "Manage order", input.orderUrl),
    html: emailLayout({
      preheader: `${input.storeName} received a new paid order.`,
      heading: "You have a new order",
      greeting: `Hi ${name},`,
      body,
      actionLabel: "Manage order",
      actionUrl: input.orderUrl
    })
  };
}

export function renderShippingUpdateEmail(input: ShippingUpdateEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const storeName = input.storeName ?? "The stall";
  const parcel = input.storeName ? `Your parcel from ${input.storeName}` : "Your parcel";
  const delivered = input.status === "DELIVERED";
  const isCorrection = input.isCorrection && !delivered;
  const what = delivered
    ? `${storeName} says that this has arrived:`
    : isCorrection
      ? `${storeName} changed the courier or the tracking number. This is in the parcel:`
      : `${storeName} sent this:`;
  const subject = delivered ? `${parcel} has arrived` : isCorrection ? `New tracking details for order ${input.orderNumber}` : `${parcel} is on the way`;
  const body = [what, ...input.items];
  const trackingNumber = input.trackingNumber?.trim();

  if (trackingNumber && !delivered) {
    body.push(input.courier ? `${input.courier}, tracking number ${trackingNumber}` : `Tracking number: ${trackingNumber}`);
  }

  if (delivered) {
    body.push(`Is something missing or not right? Open order ${input.orderNumber} to write to the stall or to return something.`);
  }

  const links = input.trackingPage && !delivered ? [{ label: "Track parcel", url: input.trackingPage }] : [];

  return {
    subject,
    text: buildText(name, subject, body, "View order", input.orderUrl, links),
    html: emailLayout({
      preheader: [what, ...input.items].join(" "),
      heading: delivered ? "Your parcel has arrived" : isCorrection ? "New tracking details" : "Your parcel is on the way",
      greeting: `Hi ${name},`,
      body,
      actionLabel: "View order",
      actionUrl: input.orderUrl,
      links,
      reason: input.forVisitor ? BOUGHT_SOMETHING : undefined
    })
  };
}

export function renderOrderRefundEmail(input: RefundNews & { recipientName: string; orderUrl: string; forVisitor?: boolean }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const { by, items, orderNumber, storeName } = input;
  const who = { BUYER: "You", SELLER: storeName, ADMIN: "We" }[by];
  const what = items.length
    ? `${who} cancelled this${by === "SELLER" ? "" : ` from ${storeName}`}, so it won’t be sent:`
    : by === "SELLER"
      ? `${storeName} is giving you money back.`
      : `We’re giving you money back for what you bought from ${storeName}.`;
  const subject = by === "BUYER" ? `You cancelled something in order ${orderNumber}` : items.length ? `Something in order ${orderNumber} was cancelled` : `Your refund for order ${orderNumber}`;
  const body = [
    what,
    ...items,
    ...(input.reason ? [`Reason: ${input.reason}`] : []),
    ...(input.amountCents ? [`You get ${formatMoney(input.amountCents, input.currency)} back, the same way you paid. Banks usually take 5 to 10 working days to show it.`] : [])
  ];

  return {
    subject,
    text: buildText(name, subject, body, "View order", input.orderUrl),
    html: emailLayout({
      preheader: what,
      heading: items.length ? "Your order has changed" : "You’re getting money back",
      greeting: `Hi ${name},`,
      body,
      actionLabel: "View order",
      actionUrl: input.orderUrl,
      reason: input.forVisitor ? BOUGHT_SOMETHING : undefined
    })
  };
}

export function renderSellerOrderRefundEmail(input: RefundNews & { recipientName: string; orderUrl: string }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const { items, orderNumber } = input;
  const who = input.by === "BUYER" ? "The buyer" : "Velabro";
  const money = formatMoney(input.amountCents, input.currency);
  const what = items.length ? `${who} cancelled this, so please don’t send it:` : `${who} gave the buyer ${money} back for what they bought from ${input.storeName}.`;
  const subject = items.length ? `Don’t send this from order ${orderNumber}` : `Money back for order ${orderNumber}`;
  const body = [
    what,
    ...items,
    ...(input.reason ? [`Reason: ${input.reason}`] : []),
    ...(items.length && input.amountCents ? [`The buyer gets ${money} back.`] : [])
  ];

  return {
    subject,
    text: buildText(name, subject, body, "See your orders", input.orderUrl),
    html: emailLayout({
      preheader: what,
      heading: items.length ? "Please don’t send this" : "The buyer got money back",
      greeting: `Hi ${name},`,
      body,
      actionLabel: "See your orders",
      actionUrl: input.orderUrl
    })
  };
}

export function renderSellerOrderReturnEmail(input: Extract<QueuedEmailJob, { kind: "seller-order-return" }> & { returnsUrl: string }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const { isMissing, orderNumber, stillMissing } = input;
  const it = isMissing ? "a missing parcel" : "a return";
  const decided = { subject: `We decided about ${it}: order ${orderNumber}`, heading: `We decided about ${it}` };
  const { heading, next, subject, what } = {
    ASKED: {
      ...(isMissing
        ? { subject: `Something from order ${orderNumber} hasn’t arrived`, heading: "Something hasn’t arrived", what: "The buyer says that this never came:" }
        : { subject: `Return for order ${orderNumber}`, heading: "A buyer wants to return something", what: "The buyer wants to return this:" }),
      next: [
        ...(isMissing ? [] : [`Why: ${input.why}.`]),
        ...(input.note ? [`In their words: ${input.note}`] : []),
        `Please ${isMissing ? "find out where it is, and " : ""}answer within 3 days. After that, we look at it ourselves.`
      ]
    },
    SENT: {
      subject: `Something from order ${orderNumber} is on its way back`,
      heading: "It’s on its way back to you",
      what: "The buyer has sent this back:",
      next: [...(input.parcel ? [input.parcel] : []), "When you have it, give the buyer their money back."]
    },
    WITHDRAWN: {
      ...(isMissing
        ? { subject: `${stillMissing ? "Something" : "It"} arrived after all: order ${orderNumber}`, heading: `${stillMissing ? "Something" : "It"} arrived after all`, what: "The buyer has this now:" }
        : { subject: `No return for order ${orderNumber} after all`, heading: "The buyer is keeping it", what: "The buyer doesn’t want to return this any more:" }),
      next: stillMissing ? ["This hasn’t arrived yet, so the buyer still waits for it:", ...stillMissing] : ["You don’t have to do anything."]
    },
    HELP_ASKED: {
      subject: `The buyer asked us to decide: order ${orderNumber}`,
      heading: "The buyer asked us to decide",
      what: "The buyer doesn’t agree with what you answered about this:",
      next: [
        "We’re going to look at it, and read what you wrote to each other about this order. If there is more that we should know, write it to the buyer there.",
        "Until we decide, you can still give the money back yourself."
      ]
    },
    ACCEPTED: {
      ...decided,
      what: "We looked at this return, and decided that the buyer can send this back to you:",
      next: [
        `Where they send it: ${input.answer}`,
        input.stallPays ? "You pay the postage." : "The buyer pays the postage.",
        "When you have it, give the buyer their money back."
      ]
    },
    REFUSED: {
      ...decided,
      what: isMissing ? "We looked at it, and decided that you don’t have to give money back for this:" : "We looked at this return, and decided that you don’t have to take this back:",
      next: [`What we told the buyer: ${input.answer}`]
    },
    NO_MORE: { ...decided, what: `We looked at ${isMissing ? "it" : "this return"}, and decided that you gave enough back for this:`, next: [`What we told the buyer: ${input.answer}`] }
  }[input.news];
  const body = [what, ...input.items, ...next];
  const action = input.news === "ASKED" ? "Answer the buyer" : "See your returns";

  return {
    subject,
    text: buildText(name, subject, body, action, input.returnsUrl),
    html: emailLayout({
      preheader: what,
      heading,
      greeting: `Hi ${name},`,
      body,
      actionLabel: action,
      actionUrl: input.returnsUrl
    })
  };
}

export function renderOrderReturnEmail(input: Extract<QueuedEmailJob, { kind: "order-return" }> & { orderUrl: string; forVisitor?: boolean }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const { answer, by, isMissing, orderNumber, storeName } = input;
  const accepted = input.news === "ACCEPTED";
  const subject = accepted ? `Send it back: order ${orderNumber}` : `${isMissing ? "What hasn’t arrived from" : "Your return for"} order ${orderNumber}`;
  const fromStall = by === "SELLER";
  const what = {
    ACCEPTED: fromStall ? `${storeName} takes this back:` : `We decided that you can send this back to ${storeName}:`,
    REFUSED: isMissing
      ? `${fromStall ? `${storeName} doesn’t` : "We looked at it, and we don’t"} give you money back for this:`
      : fromStall
        ? `${storeName} doesn’t take this back:`
        : "We looked at your return, and you can’t give this back:",
    NO_MORE: `We looked at ${isMissing ? "it" : "your return"}, and you don’t get more money back for this:`
  }[input.news];
  const body = [
    what,
    ...input.items,
    ...(accepted
      ? [
          `Where to send it: ${answer}`,
          input.stallPays ? `${storeName} pays the postage.` : "You pay the postage.",
          `Send it within ${SEND_DAYS} days, and then say so on your order, so that they expect it. You get ${formatMoney(input.amountCents, input.currency)} back when the stall has it.`
        ]
      : [`Reason: ${answer}`, ...(fromStall ? ["If you don’t agree, you can ask us to look at it. The button for that is on your order."] : [])])
  ];

  return {
    subject,
    text: buildText(name, subject, body, "View order", input.orderUrl),
    html: emailLayout({
      preheader: what,
      heading: isMissing ? "About what hasn’t arrived" : { ACCEPTED: "You can send it back", REFUSED: "You can’t return this", NO_MORE: "We looked at your return" }[input.news],
      greeting: `Hi ${name},`,
      body,
      actionLabel: "View order",
      actionUrl: input.orderUrl,
      reason: input.forVisitor ? BOUGHT_SOMETHING : undefined
    })
  };
}

export function renderReviewNewsEmail(input: Extract<QueuedEmailJob, { kind: "review-news" }> & { orderUrl: string; forVisitor?: boolean }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const { storeName, text } = input;
  // A line break in a title would break the subject.
  const title = input.productTitle.replace(/\s+/g, " ").trim();
  const { body, heading, subject } = {
    REPLIED: {
      subject: `${storeName} replied to your review of ${title}`,
      heading: `${storeName} replied to you`,
      body: [`You reviewed ${title}, and this is what they say:`, text]
    },
    TAKEN_DOWN: {
      subject: `We took down your review of ${title}`,
      heading: "We took down your review",
      body: [`Other people can’t see your review of ${title} any more.`, `Reason: ${text}`]
    }
  }[input.news];

  return {
    subject,
    text: buildText(name, heading, body, "See your review", input.orderUrl),
    html: emailLayout({
      preheader: body[0],
      heading,
      greeting: `Hi ${name},`,
      body,
      actionLabel: "See your review",
      actionUrl: input.orderUrl,
      reason: input.forVisitor ? BOUGHT_SOMETHING : undefined
    })
  };
}

export function renderChatEmail(input: Extract<QueuedEmailJob, { kind: "chat-closed" | "chat-message" }> & { chatUrl: string; forVisitor?: boolean }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  // A line break in a title would break the subject.
  const about = input.about.replace(/\s+/g, " ").trim();
  const { actionLabel, body, subject } =
    input.kind === "chat-message"
      ? {
          subject: `${input.from} wrote to you about ${about}`,
          body: [...input.text.split(/\n+/), "Please answer on Velabro. They don’t get answers to this email."],
          actionLabel: "Read and answer"
        }
      : {
          subject: `We closed your conversation with ${input.from} about ${about}`,
          body: ["Nobody can write in it any more. You can still read it.", `Reason: ${input.reason}`],
          actionLabel: "Read it"
        };

  return {
    subject,
    text: buildText(name, subject, body, actionLabel, input.chatUrl),
    html: emailLayout({
      preheader: body[0],
      heading: subject,
      greeting: `Hi ${name},`,
      body,
      actionLabel,
      actionUrl: input.chatUrl,
      reason: input.forVisitor ? BOUGHT_SOMETHING : undefined
    })
  };
}

export function renderStallOpenEmail(input: Extract<QueuedEmailJob, { kind: "stall-open" }> & { stallUrl: string }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = "Your stall is open";
  const body = [`Shoppers can visit ${input.storeName} now, and buy what’s in it.`, "We send you an email when the first order comes in."];

  return {
    subject,
    text: buildText(name, subject, body, "See your stall", input.stallUrl),
    html: emailLayout({ preheader: body[0], heading: subject, greeting: `Hi ${name},`, body, actionLabel: "See your stall", actionUrl: input.stallUrl })
  };
}

export function renderAccountClosedEmail(input: Extract<QueuedEmailJob, { kind: "account-closed" }> & { marketplaceUrl: string }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = "Your Velabro account is closed";
  const body = [
    "We deleted your name, email address, phone number and saved addresses from it, and we don’t send you anything any more. Your past orders stay in our books, without your name.",
    "If you didn’t do this, somebody else knows your password. Change it wherever else you use it, and answer this email."
  ];

  return {
    subject,
    text: buildText(name, subject, body, "Go to Velabro", input.marketplaceUrl),
    html: emailLayout({ preheader: body[0], heading: subject, greeting: `Hi ${name},`, body, actionLabel: "Go to Velabro", actionUrl: input.marketplaceUrl, reason: "You received this email because you had a Velabro account." })
  };
}

export function renderPayoutAccountEmail(input: Extract<QueuedEmailJob, { kind: "payout-account" }> & { payoutsUrl: string; resetUrl: string }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const subject = "Your payout details have changed";
  const body = [
    `From now on we send the money you earn to ${input.bank}, to the account that ends in ${input.ending}.`,
    "If you didn’t change this, someone else can get into your account. Choose a new password first, and then put your own details back."
  ];
  const links = [{ label: "Choose a new password", url: input.resetUrl }];

  return {
    subject,
    text: buildText(name, subject, body, "See your payouts", input.payoutsUrl, links),
    html: emailLayout({ preheader: body[0], heading: subject, greeting: `Hi ${name},`, body, actionLabel: "See your payouts", actionUrl: input.payoutsUrl, links })
  };
}

export function renderPayoutEmail(input: Extract<QueuedEmailJob, { kind: "payout" }> & { payoutsUrl: string }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const money = formatMoney(input.amountCents, input.currency);
  const day = describeDays(new Date(input.day), new Date(input.day));
  const { body, label, subject, url } = {
    SENT: {
      subject: `We sent you ${money}`,
      body: [
        `Your payout of Friday ${day} is on its way to ${input.bank}, to the account that ends in ${input.ending}.`,
        ...(input.reference ? [`The reference is ${input.reference}.`] : []),
        "Banks can take a few working days to show it."
      ],
      label: "See what is in it",
      url: `${input.payoutsUrl}/${input.payoutId}`
    },
    FAILED: {
      subject: `Your payout of ${money} didn’t get through`,
      body: [`We couldn’t get your payout of Friday ${day} to you.`, `Reason: ${input.reason}`, "Please check your payout details. The money is still yours, and we send it again."],
      label: "Check your details",
      url: input.payoutsUrl
    }
  }[input.news];

  return {
    subject,
    text: buildText(name, subject, body, label, url),
    html: emailLayout({ preheader: body[0], heading: subject, greeting: `Hi ${name},`, body, actionLabel: label, actionUrl: url })
  };
}

/** The newest order has the button, and older ones have a link. */
export function renderOrderLinksEmail(input: { recipientName: string; orders: { orderNumber: string; placedAt: string; url: string }[] }): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  const describe = ({ orderNumber, placedAt }: { orderNumber: string; placedAt: string }) =>
    `Order ${orderNumber}, ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(placedAt))}`;
  const [newest, ...older] = input.orders;
  const subject = older.length ? "The links to your orders" : "The link to your order";
  const body = [
    "Someone asked us for this with your email address. If it wasn’t you, you can ignore this email.",
    "Whoever has a link can see that order and where it goes, so keep this email to yourself.",
    ...(older.length ? [`The newest is ${describe(newest)}. The others are below.`] : [describe(newest)])
  ];
  const links = older.map((order) => ({ label: describe(order), url: order.url }));

  return {
    subject,
    text: buildText(name, subject, body, "See your order", newest.url, links),
    html: emailLayout({
      preheader: "Follow each parcel, and see what you bought.",
      heading: subject,
      greeting: `Hi ${name},`,
      body,
      actionLabel: "See your order",
      actionUrl: newest.url,
      links,
      reason: BOUGHT_SOMETHING
    })
  };
}

export function renderBackInStockEmail(input: BackInStockEmailInput): EmailTemplate {
  const name = input.recipientName.trim() || "there";
  // A line break in a title would break the subject.
  const title = input.productTitle.replace(/\s+/g, " ").trim();
  const subject = `Back in stock: ${title}`;
  const body = [
    `You asked us to tell you when ${title} from ${input.storeName} is back. It is, and we can’t say for how long.`,
    "This is the only email we send about it. If you didn’t ask for this, you can ignore it."
  ];

  return {
    subject,
    text: buildText(name, subject, body, "See it", input.productUrl),
    html: emailLayout({
      preheader: `${input.storeName} has it again.`,
      heading: "It’s back in stock",
      greeting: `Hi ${name},`,
      body,
      actionLabel: "See it",
      actionUrl: input.productUrl,
      reason: "You received this email because someone asked for it with this address."
    })
  };
}

export function buildText(
  recipientName: string,
  heading: string,
  body: string[],
  actionLabel: string,
  actionUrl: string,
  links: EmailLink[] = []
) {
  return [
    `Hi ${recipientName},`,
    "",
    heading,
    ...body,
    "",
    `${actionLabel}: ${actionUrl}`,
    ...links.map(({ label, url }) => `${label}: ${url}`),
    "",
    "The Velabro team"
  ].join("\n");
}

/** "3 items and $6.00 for delivery, minus $5.00 with the code FERN10, plus $17.12 for tax, $232.12" */
function describeTotal({ currency, deliveryCents, discount, itemCount, taxCents, totalCents }: OrderEmailInput) {
  const delivery = deliveryCents ? ` and ${formatMoney(deliveryCents, currency)} for delivery` : "";
  const less = discount ? `, minus ${formatMoney(discount.cents, currency)} with the code ${discount.code}` : "";
  const tax = taxCents ? `, plus ${formatMoney(taxCents, currency)} for tax` : "";

  return `${formatItemCount(itemCount)}${delivery}${less}${tax}, ${formatMoney(totalCents, currency)}`;
}

function formatItemCount(itemCount: number) {
  return `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
}

function formatMoney(totalCents: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase()
    }).format(totalCents / 100);
  } catch {
    return `${currency.toUpperCase()} ${(totalCents / 100).toFixed(2)}`;
  }
}

export function emailLayout(input: {
  preheader: string;
  heading: string;
  greeting?: string;
  body: string[];
  actionLabel: string;
  actionUrl: string;
  /** Other places to go, below the button. */
  links?: EmailLink[];
  /** Why this person gets it. */
  reason?: string;
}) {
  const paragraphs = input.body
    .map((paragraph) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.55;">${escapeHtml(paragraph)}</p>`)
    .join("");
  const links = (input.links ?? [])
    .map(({ label, url }) => `<p style="margin:18px 0 0;font-size:16px;line-height:1.55;"><a href="${escapeHtml(normalizeActionUrl(url))}" style="color:#14201B;">${escapeHtml(label)}</a></p>`)
    .join("");
  // The striped awning from the shop, drawn with table cells because many mail apps block pictures.
  const awning = Array.from({ length: 20 }, (_, index) =>
    `<td width="5%" height="16" style="height:16px;font-size:0;line-height:0;background:${index % 2 ? "#D1DBD7" : "#17493A"};border-radius:0 0 8px 8px;">&nbsp;</td>`
  ).join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escapeHtml(input.heading)}</title>
  </head>
  <body style="margin:0;background:#EFEEEB;color:#14201B;font-family:'Hanken Grotesk',Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#EFEEEB;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;">
            <tr>
              <td style="padding:22px 32px 18px;font-size:22px;font-weight:700;">Velabro</td>
            </tr>
            <tr>
              <td><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${awning}</tr></table></td>
            </tr>
            <tr>
              <td style="padding:34px 32px;">
                <h1 style="margin:0 0 18px;font-size:28px;line-height:1.2;">${escapeHtml(input.heading)}</h1>
                ${input.greeting ? `<p style="margin:0 0 16px;font-size:16px;line-height:1.55;">${escapeHtml(input.greeting)}</p>` : ""}
                ${paragraphs}
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:26px;">
                  <tr>
                    <td style="border-radius:4px;background:#17493A;">
                      <a href="${escapeHtml(normalizeActionUrl(input.actionUrl))}" style="display:inline-block;padding:13px 22px;color:#ffffff;text-decoration:none;font-size:16px;font-weight:700;">${escapeHtml(input.actionLabel)}</a>
                    </td>
                  </tr>
                </table>
                ${links}
              </td>
            </tr>
            <tr>
              <td style="border-top:1px solid #DADEDA;padding:22px 32px;color:#59655F;font-size:14px;line-height:1.5;">${escapeHtml(input.reason ?? "You received this email because you have a Velabro account.")}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function normalizeActionUrl(value: string) {
  try {
    const url = new URL(value);

    if (!["https:", "http:"].includes(url.protocol)) {
      return "#";
    }

    return url.toString();
  } catch {
    return "#";
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    };

    return entities[character];
  });
}
