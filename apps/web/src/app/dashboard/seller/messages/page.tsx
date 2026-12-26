import type { Metadata } from "next";
import { SellerChats } from "@/components/sellers/seller-chats";

export const metadata: Metadata = { title: "Messages" };

export default function SellerMessagesPage() {
  return <SellerChats />;
}
