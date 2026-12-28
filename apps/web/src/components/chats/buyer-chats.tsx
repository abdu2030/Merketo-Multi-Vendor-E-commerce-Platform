"use client";

import { useMemo } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ChatList } from "@/components/chats/chat-list";
import { Conversation } from "@/components/chats/conversation";
import Link from "@/components/ui/link";
import { buyerChats } from "@/lib/chats";

/** What a buyer and the stalls wrote to each other: all of it, or one conversation. */
export function BuyerChats({ id }: { id?: string }) {
  const { accessToken } = useAuth();
  const access = useMemo(() => buyerChats(accessToken), [accessToken]);

  return id ? (
    <Conversation access={access} backTo={{ href: access.page, label: "Your messages" }} id={id} />
  ) : (
    <ChatList access={access} action={<Link className="btn" href="/dashboard/orders">See your orders</Link>}>
      Ask a stall about something on its product page, or write to it from your order.
    </ChatList>
  );
}
