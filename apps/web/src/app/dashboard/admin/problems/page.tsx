import type { Metadata } from "next";
import { Problems } from "@/components/admin/problems";

export const metadata: Metadata = { title: "Problems" };

export default function Page() {
  return <Problems />;
}
