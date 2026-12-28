import type { Metadata } from "next";
import { VisitorChat } from "@/components/chats/visitor-chat";
import { unlisted } from "@/lib/site";

export const dynamic = "force-dynamic";
// Whoever has this address can see the order, so it must not be passed on to other sites.
export const metadata: Metadata = { title: "Messages", referrer: "no-referrer", robots: unlisted };

export default async function VisitorConversationPage({ params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;

  return <VisitorChat id={id} linkKey={key} />;
}
