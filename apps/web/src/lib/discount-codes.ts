import { apiRequest } from "./api";
import type { DiscountKind } from "./discounts";

/** Everything someone chooses about a code. Null means there is no such limit. */
export type DiscountTerms = {
  code: string;
  kind: DiscountKind;
  /** The percentage, or the amount in cents. 0 for free delivery. */
  amount: number;
  minSpendCents: number | null;
  startsAt: string | null;
  /** The moment it stops, so the first one after its last day. */
  endsAt: string | null;
  maxUses: number | null;
  oncePerBuyer: boolean;
};

export type DiscountCode = DiscountTerms & { id: string; startsAt: string; uses: number };

/** A stall's codes count for its own things, and the marketplace's for everything. */
export type CodeOwner = "stall" | "marketplace";

const paths: Record<CodeOwner, string> = { stall: "/seller/store/discounts", marketplace: "/admin/discounts" };

export function getDiscountCodes(accessToken: string, owner: CodeOwner) {
  return apiRequest<DiscountCode[]>(paths[owner], { token: accessToken });
}

/** Changes the code with this id, or makes a new one without it. Answers with the whole list. */
export function saveDiscountCode(accessToken: string, owner: CodeOwner, terms: DiscountTerms, id?: string) {
  return apiRequest<DiscountCode[]>(id ? `${paths[owner]}/${id}` : paths[owner], {
    method: id ? "PUT" : "POST",
    token: accessToken,
    body: JSON.stringify(terms)
  });
}

export function deleteDiscountCode(accessToken: string, owner: CodeOwner, id: string) {
  return apiRequest<DiscountCode[]>(`${paths[owner]}/${id}`, { method: "DELETE", token: accessToken });
}
