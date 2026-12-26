import type { ProductStatus } from "./seller-products";

/** What a stall that isn't open yet has of everything it needs. */
export type StallSetup = {
  hasPhoto: boolean;
  hasDelivery: boolean;
  hasAccount: boolean;
  /** The one that is closest to the shop. */
  product: { id: string; title: string; status: ProductStatus } | null;
};

export type SetupStep = {
  /** With "WAITING", it is our turn. */
  state: "TO_DO" | "WAITING" | "DONE";
  title: string;
  /** Empty when there is nothing more to say. */
  text: string;
  link: { href: string; label: string };
};

const SELLER = "/dashboard/seller";

export function listSteps({ hasAccount, hasDelivery, hasPhoto, product }: StallSetup): SetupStep[] {
  return [
    describe(hasPhoto, "settings", "A photo of your stall", "You, your workshop or your work. It’s the first thing shoppers see.", "Add a photo"),
    describe(hasDelivery, "delivery", "Your delivery prices", "What it costs to send something, and how long it’s on the way.", "Set prices"),
    describe(hasAccount, "payouts", "Where your money goes", "Your bank, or mobile money such as Telebirr. We pay you on Fridays.", "Add your account"),
    describeProduct(product)
  ];
}

function describe(isDone: boolean, page: string, title: string, text: string, label: string): SetupStep {
  const href = `${SELLER}/${page}`;

  return isDone ? { state: "DONE", title, text: "", link: { href, label: "Change" } } : { state: "TO_DO", title, text, link: { href, label } };
}

/** Of what the seller has to do. We do the rest. */
export function countLeft(setup: StallSetup) {
  return listSteps(setup).filter(({ state }) => state === "TO_DO").length;
}

function describeProduct(product: StallSetup["product"]): SetupStep {
  const title = "Your first product";

  if (!product) {
    return {
      state: "TO_DO",
      title,
      text: "A photo, a price and a few words about it. We check it before shoppers see it.",
      link: { href: `${SELLER}/products/new`, label: "Add a product" }
    };
  }

  const href = `${SELLER}/products/${product.id}`;

  switch (product.status) {
    case "APPROVED":
      return { state: "DONE", title, text: `We’ve approved “${product.title}”.`, link: { href, label: "See it" } };
    case "PENDING_REVIEW":
      return { state: "WAITING", title, text: `We’re checking “${product.title}”. You don’t have to do anything.`, link: { href, label: "See it" } };
    case "REJECTED":
      return { state: "TO_DO", title, text: `We couldn’t accept “${product.title}” yet. Read why, change it and send it again.`, link: { href, label: "See why" } };
    default:
      return { state: "TO_DO", title, text: `“${product.title}” is still a draft. Finish it, then send it to us.`, link: { href, label: "Finish it" } };
  }
}
