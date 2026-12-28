"use client";

import { useMemo } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ChatList } from "@/components/chats/chat-list";
import { Conversation } from "@/components/chats/conversation";
import Link from "@/components/ui/link";
import { stallChats } from "@/lib/chats";

/** What buyers wrote to your stall, and what you answered: all of it, or one conversation. */
export function SellerChats({ id }: { id?: string }) {
  const { accessToken } = useAuth();
  const access = useMemo(() => stallChats(accessToken), [accessToken]);

  return id ? (
    <Conversation access={access} backTo={{ href: access.page, label: "All messages" }} id={id} />
  ) : (
    <ChatList access={access} action={<Link className="btn" href="/dashboard/seller/orders">See your orders</Link>}>
      Shoppers can ask you about anything you sell. You can write to someone who bought from you, from their order.
    </ChatList>
  );
}
