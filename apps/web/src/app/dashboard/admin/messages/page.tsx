import type { Metadata } from "next";
import { AdminChats } from "@/components/admin/admin-chats";

export const metadata: Metadata = { title: "Messages" };

export default function AdminMessagesPage() {
  return <AdminChats />;
}
