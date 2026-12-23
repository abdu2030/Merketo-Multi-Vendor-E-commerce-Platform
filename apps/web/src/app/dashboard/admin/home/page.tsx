import type { Metadata } from "next";
import { HomeEditor } from "@/components/admin/home/home-editor";

export const metadata: Metadata = { title: "Home page" };

export default function Page() {
  return <HomeEditor />;
}
