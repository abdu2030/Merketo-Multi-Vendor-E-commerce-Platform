import { BadRequestException, ConflictException } from "@nestjs/common";
import { ProductStatus } from "@prisma/client";

type Words = {
  categoryId: string;
  title: string;
  slug: string;
  description: string;
  tags: string[];
  optionNames: string[];
  variants: { optionValues: string[] }[];
};

type Shown = { title: string; description: string; priceCents: number; photoCount: number };

/** Shoppers can see it, or an administrator is about to look at it. */
export function isOutOfDraft(status: ProductStatus) {
  return status === ProductStatus.APPROVED || status === ProductStatus.PENDING_REVIEW;
}

/** Someone may still have a draft open that is on sale by now. Their next words would take it off sale without a warning. */
export function assertSameStatus(now: ProductStatus, seen?: ProductStatus) {
  if (seen && seen !== now) {
    throw new ConflictException("This product has changed since you opened it. Look at it again, then save.");
  }
}

/** Whether shoppers would read something that nobody has checked. A new price, a new order or fewer choices need no check. */
export function hasNewWords(checked: Words, saved: Words) {
  const known = new Set([...checked.tags, ...listOptionWords(checked)]);

  return (
    (["categoryId", "title", "slug", "description"] as const).some((field) => saved[field] !== checked[field]) ||
    [...saved.tags, ...listOptionWords(saved)].some((word) => !known.has(word))
  );
}

/** A draft can be unfinished. This says what it still needs. Leave out what doesn't have to be looked at. */
export function assertFinished({ description, photoCount, priceCents, title }: Partial<Shown>) {
  const problems = [
    title !== undefined && title.length < 3 ? "Give it a name of at least 3 characters." : "",
    photoCount === 0 ? "Add at least one photo." : "",
    description !== undefined && description.length < 20 ? "Write at least 20 characters about it." : "",
    priceCents !== undefined && priceCents < 1 ? "Enter a price above zero." : ""
  ].filter(Boolean);

  if (problems.length) {
    throw new BadRequestException(problems.join(" "));
  }
}

function listOptionWords({ optionNames, variants }: Words) {
  return [...optionNames, ...variants.flatMap(({ optionValues }) => optionValues)];
}
