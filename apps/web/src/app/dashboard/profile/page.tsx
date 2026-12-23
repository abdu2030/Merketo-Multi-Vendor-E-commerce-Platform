import type { Metadata } from "next";
import { ProfileDetails } from "@/components/account/profile-details";

export const metadata: Metadata = { title: "Your details" };

export default function ProfilePage() {
  return <ProfileDetails />;
}
