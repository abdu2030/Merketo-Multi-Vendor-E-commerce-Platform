import { OrderStatus, Prisma, ReviewFit, ReviewStatus } from "@prisma/client";
import { WITHOUT_LINKS } from "../../common/validation/is-text.decorator";
import { hasLeftStall } from "../orders/parcel-steps";
import { isSize } from "../products/product-filters";
import { CLOSED_NAME } from "../users/closed-account";

export const reviewSelect = {
  id: true,
  rating: true,
  comment: true,
  fit: true,
  usualSize: true,
  images: true,
  reply: true,
  repliedAt: true,
  createdAt: true,
  photos: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { url: true } },
  buyer: { select: { fullName: true } },
  orderItem: { select: { optionLabel: true, order: { select: { contactName: true } } } }
} satisfies Prisma.ReviewSelect;

/** With what only the person who wrote it needs to know. */
export const ownReviewSelect = { ...reviewSelect, buyerId: true, productId: true, orderItemId: true, status: true, takenDownFor: true } satisfies Prisma.ReviewSelect;

/** Waits for an administrator. */
export const reported = { status: ReviewStatus.APPROVED, reports: { some: {} } } satisfies Prisma.ReviewWhereInput;

export const REVIEWS_ON_A_PAGE = 6;

export const REVIEW_IS_GONE = "This review isn’t there any more.";

/** Fewer people than this can't speak for everyone. */
const FEWEST_TO_TRUST = 3;

type Review = Prisma.ReviewGetPayload<{ select: typeof reviewSelect }>;
type OwnReview = Prisma.ReviewGetPayload<{ select: typeof ownReviewSelect }>;
type Bought = { id: string; productId: string; storeId: string; optionLabel: string | null; sellerFulfillmentStatus: OrderStatus };

/** What the buyer had in their hands, also when they sent it back. Otherwise someone could praise a thing and then cancel it. */
export const canBeReviewed = (status: OrderStatus) => hasLeftStall(status) || status === OrderStatus.REFUNDED;

/** What one person wrote, with an account or without one. Their email address says who they are. */
export function writtenBy(email: string): Prisma.ReviewWhereInput {
  return { OR: [{ buyer: { email } }, { buyerId: null, orderItem: { order: { contactEmail: email } } }] };
}

/** The stall of whoever buys here. Nobody reviews their own things. */
export function stallOf(email: string): Prisma.StoreWhereInput {
  return { sellerProfile: { user: { email } } };
}

/** A review the way everyone sees it. */
export function describeReview({ buyer, comment, createdAt, fit, id, images, orderItem, photos, rating, repliedAt, reply, usualSize }: Review) {
  return {
    id,
    rating,
    comment,
    photos: [...images, ...photos.map(({ url }) => url)],
    fit,
    usualSize,
    bought: chosenWords(orderItem?.optionLabel),
    name: publicName(buyer?.fullName ?? orderItem?.order.contactName ?? ""),
    createdAt,
    reply: reply && { text: reply, writtenAt: repliedAt }
  };
}

/**
 * What the buyer wrote about the things in an order, and what they can still write about.
 * An account sees its review with every order. An email address isn't proof enough for that,
 * so what someone wrote without an account only shows up in the order it belongs to.
 */
export function describeWriting(items: Bought[], reviews: OwnReview[], { hasAccount, ownStoreId }: { hasAccount: boolean; ownStoreId?: string }) {
  return {
    reviews: reviews.flatMap((review) => {
      const item = items.find(({ id }) => id === review.orderItemId) ?? (hasAccount && review.buyerId ? items.find(({ productId }) => productId === review.productId) : undefined);

      return item
        ? { ...describeReview(review), itemId: item.id, takenDownFor: review.status === ReviewStatus.APPROVED ? null : (review.takenDownFor ?? "") }
        : [];
    }),
    reviewable: items
      .filter(({ productId, sellerFulfillmentStatus, storeId }) =>
        canBeReviewed(sellerFulfillmentStatus) && storeId !== ownStoreId && !reviews.some((review) => review.productId === productId)
      )
      .map(({ id, optionLabel }) => ({ itemId: id, asksFit: hasSize(optionLabel) }))
  };
}

/** How it fits most of the people who said so. Null when they don't agree, or when there are too few of them. */
export function commonFit(answers: { fit: ReviewFit | null; count: number }[]) {
  const known = answers.filter(({ fit }) => fit);
  const total = known.reduce((sum, { count }) => sum + count, 0);

  return total >= FEWEST_TO_TRUST ? (known.find(({ count }) => count > total / 2)?.fit ?? null) : null;
}

/** Whether it makes sense to ask how it fits. */
export function hasSize(optionLabel: string | null) {
  return readOptions(optionLabel).some(({ name }) => isSize(name));
}

/** "Blue, 42" */
function chosenWords(optionLabel?: string | null) {
  return readOptions(optionLabel).map(({ value }) => value).join(", ") || null;
}

/** Takes "Colour: Blue, Size: 42" apart again. */
function readOptions(optionLabel?: string | null) {
  return (optionLabel ?? "").split(/, (?=[^:,]+: )/).flatMap((part) => {
    const end = part.indexOf(": ");

    return end > 0 ? { name: part.slice(0, end), value: part.slice(end + 2) } : [];
  });
}

/** "Sara K.", because everyone can read a review. Some people type their email address where their name should be. */
export function publicName(fullName: string) {
  const [first, ...others] = fullName.trim().split(/\s+/);
  const last = others.at(-1);

  if (!first || fullName === CLOSED_NAME || !WITHOUT_LINKS.test(first)) {
    return "A buyer";
  }

  return last ? `${first} ${[...last][0].toUpperCase()}.` : first;
}
