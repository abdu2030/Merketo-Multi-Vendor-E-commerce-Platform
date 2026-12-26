"use client";

import { useMemo } from "react";
import { Conversation } from "@/components/chats/conversation";
import { useAddressOffPaper } from "@/components/orders/use-address-off-paper";
import { ShopFrame } from "@/components/shop/shop-frame";
import { visitorChats } from "@/lib/chats";
import { orderWithLink } from "@/lib/orders";

/** A conversation about an order that was paid for without an account, opened from the link in its emails. */
export function VisitorChat({ id, linkKey }: { id: string; linkKey: string }) {
  useAddressOffPaper();
  const access = useMemo(() => visitorChats(linkKey), [linkKey]);

  return (
    <ShopFrame>
      <div className="page pt-7 lg:pt-10">
        <Conversation access={access} backTo={{ href: orderWithLink(linkKey).page, label: "Your order" }} id={id} />
      </div>
    </ShopFrame>
  );
}
