import type { Metadata } from "next";
import { SellerChats } from "@/components/sellers/seller-chats";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Messages" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  return <SellerChats id={(await params).id} />;
}
