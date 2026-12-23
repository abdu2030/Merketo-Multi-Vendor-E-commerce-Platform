import type { Metadata } from "next";
import { NotificationCenter } from "@/components/notifications/notification-center";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return <NotificationCenter />;
}
