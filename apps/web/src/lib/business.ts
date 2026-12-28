/**
 * What only the owner can say. Fill all of it in before the launch: as long as something is null, the pages show a marked gap,
 * and check-live.js says so.
 */
export const BUSINESS: Record<BusinessDetail, string | null> = {
  name: null,
  address: null,
  email: null,
  story: null
};

/** What a gap asks for. */
export const MISSING = {
  name: "the name of the business",
  address: "its address",
  email: "the email address that people can write to",
  story: "two or three sentences about you: who started this shop, and why"
};

export type BusinessDetail = keyof typeof MISSING;
