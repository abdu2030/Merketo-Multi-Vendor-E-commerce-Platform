import type { Metadata } from "next";
import { BuyerChats } from "@/components/chats/buyer-chats";

export const metadata: Metadata = { title: "Messages" };

export default function MessagesPage() {
  return <BuyerChats />;
}
