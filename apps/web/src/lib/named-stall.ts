import { formatDay } from "./format";

export const stallColors = ["GREEN", "TOMATO", "COBALT", "MARIGOLD", "SKY"] as const;

export type StallColor = (typeof stallColors)[number];

/** What a page needs to name a stall. */
export type NamedStall = {
  name: string;
  slug: string;
  /** Null until the seller chooses one. */
  awningColor: StallColor | null;
};

/** For a stall that its seller has closed for a while. The day is null when they don't know it yet. */
export type StallPause = { reopensOn: string | null };

/** "Fern & Clay is taking a break. It opens again on 10 January 2027." */
export function describePause(name: string, { reopensOn }: StallPause) {
  return `${name} is taking a break.${reopensOn ? ` It opens again on ${formatDay(reopensOn)}.` : ""}`;
}
