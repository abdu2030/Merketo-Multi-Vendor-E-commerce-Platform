"use client";

import { useMemo } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Conversation } from "@/components/chats/conversation";
import { buyerChats } from "@/lib/chats";

/** What a buyer and a stall wrote to each other. */
export function BuyerChats({ id }: { id: string }) {
  const { accessToken } = useAuth();
  const access = useMemo(() => buyerChats(accessToken), [accessToken]);

  return <Conversation access={access} backTo={{ href: access.page, label: "Your messages" }} id={id} />;
}
