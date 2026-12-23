import type { Metadata } from "next";
import { StoreSettingsForm } from "@/components/sellers/store-settings-form";

export const metadata: Metadata = { title: "Stall settings" };

export default function Page() {
  return <StoreSettingsForm />;
}
