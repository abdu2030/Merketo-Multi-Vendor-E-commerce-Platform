import type { Metadata } from "next";
import { NewProduct } from "@/components/sellers/new-product";

export const metadata: Metadata = { title: "Add a product" };

export default function Page() {
  return <NewProduct />;
}
