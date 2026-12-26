export const stallColors = ["GREEN", "TOMATO", "COBALT", "MARIGOLD", "SKY"] as const;

export type StallColor = (typeof stallColors)[number];

/** What a page needs to name a stall. */
export type NamedStall = {
  name: string;
  slug: string;
  /** Null until the seller chooses one. */
  awningColor: StallColor | null;
};
