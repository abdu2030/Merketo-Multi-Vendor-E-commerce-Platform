import { apiRequest } from "./api";

/** Something that went wrong in the shop, however often it happened. It never says who it happened to. */
export type Problem = {
  id: string;
  kind: "REQUEST" | "BACKGROUND" | "PAGE";
  /** Where, such as "POST /api/checkout/sessions" or "/products/[slug]". */
  place: string;
  /** For whoever repairs it. */
  message: string;
  count: number;
  firstAt: string;
  lastAt: string;
};

export function getProblems(token: string | null, page: number) {
  return apiRequest<{ items: Problem[]; hasMore: boolean }>(`/admin/problems?page=${page}`, { token });
}

export const solveProblem = (token: string, id: string) => apiRequest<void>(`/admin/problems/${id}`, { method: "DELETE", token });
