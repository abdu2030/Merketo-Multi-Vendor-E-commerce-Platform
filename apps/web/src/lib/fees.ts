import { apiRequest } from "./api";

/** What we keep of a price, in hundredths of a percent: 1250 is 12.5%. */
export type AdminFees = {
  /** The usual fee, for everything that isn't in one of these categories. */
  basisPoints: number;
  categories: { basisPoints: number; categoryId: string; /** The category that it is in. */ inside: string | null; name: string }[];
};

export type NewFees = { basisPoints: number; categories: { basisPoints: number; categoryId: string }[] };

export function getAdminFees(accessToken: string) {
  return apiRequest<AdminFees>("/admin/fees", { token: accessToken });
}

/** Replaces all fees. Refused when they aren't what they were in `from`, because someone else changed them. */
export function saveFees(accessToken: string, from: NewFees, to: NewFees) {
  const plain = ({ basisPoints, categories }: NewFees) => ({ basisPoints, categories: categories.map((one) => ({ basisPoints: one.basisPoints, categoryId: one.categoryId })) });

  return apiRequest<AdminFees>("/admin/fees", { method: "PUT", token: accessToken, body: JSON.stringify({ from: plain(from), to: plain(to) }) });
}
