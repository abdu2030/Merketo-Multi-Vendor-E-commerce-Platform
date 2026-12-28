import { apiRequest } from "./api";

export type Category = {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  /** Whether something in it costs less than usual right now. */
  hasSale: boolean;
};

export function getCategories() {
  return apiRequest<Category[]>("/categories");
}
