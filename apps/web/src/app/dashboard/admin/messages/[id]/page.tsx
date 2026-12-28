import type { Metadata } from "next";
import { AdminChat } from "@/components/admin/admin-chat";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  return <AdminChat id={(await params).id} />;
}
