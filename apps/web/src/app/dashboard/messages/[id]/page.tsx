import type { Metadata } from "next";
import { BuyerChats } from "@/components/chats/buyer-chats";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  return <BuyerChats id={(await params).id} />;
}
