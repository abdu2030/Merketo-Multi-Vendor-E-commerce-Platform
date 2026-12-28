import type { Metadata } from "next";
import { FollowedStalls } from "@/components/account/followed-stalls";

export const metadata: Metadata = { title: "Stalls you follow" };

export default function FollowingPage() {
  return <FollowedStalls />;
}
