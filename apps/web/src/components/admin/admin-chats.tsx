"use client";

import { useCallback, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { ChatReports } from "@/components/admin/chat-reports";
import { useAuth } from "@/components/auth/auth-provider";
import Link from "@/components/ui/link";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { usePages } from "@/components/ui/use-pages";
import { getReportedChats } from "@/lib/chats";

/** Conversations that a buyer or a stall reported, and the ones that are closed. */
export function AdminChats() {
  const { accessToken } = useAuth();
  const { stats } = useAdmin();
  const [showsClosed, setShowsClosed] = useState(false);
  const { error, isLoading, reload, showMore, shown } = usePages(
    useCallback((page: number) => getReportedChats(accessToken, page, showsClosed), [accessToken, showsClosed]),
    "We couldn’t load the conversations. Please try again."
  );

  return (
    <>
      <PageHead title="Messages">
        <p>You can only read a conversation that the buyer or the stall reported. What belongs to a return that waits for us is on its order. We keep a record of who reads what.</p>
      </PageHead>
      <div className="mt-6 flex flex-wrap gap-2">
        {[false, true].map((closed) => (
          <button aria-pressed={showsClosed === closed} className="chip" key={String(closed)} onClick={() => setShowsClosed(closed)} type="button">
            {closed ? "Closed" : `Reported${stats ? ` (${stats.reportedChats})` : ""}`}
          </button>
        ))}
      </div>
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {!shown && isLoading ? <Loading>Loading the conversations...</Loading> : null}
      {shown?.items.length ? (
        <ul aria-busy={isLoading} className="mt-2">
          {shown.items.map((chat) => (
            <li className="max-w-2xl border-b border-line py-6" key={chat.id}>
              <h2 className="break-words font-sans text-base font-semibold tracking-normal">
                {chat.buyerName} and {chat.stall.name}
              </h2>
              <p className="break-words text-sm text-muted">About {chat.about.name}</p>
              <ChatReports chat={chat} />
              <Link className="btn btn-outline btn-small mt-4" href={`/dashboard/admin/messages/${chat.id}`}>
                Read it<span className="sr-only">, between {chat.buyerName} and {chat.stall.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : shown ? (
        <div className="mt-6">
          <Empty title={showsClosed ? "Nothing is closed" : "No conversations to check"}>
            {showsClosed ? "What you close shows up here, and you can open it again." : "When a buyer or a stall reports a conversation, you read it here and decide."}
          </Empty>
        </div>
      ) : null}
      {shown?.hasMore ? (
        <button className="btn btn-outline btn-small mt-8" disabled={isLoading} onClick={() => void showMore()} type="button">
          {isLoading ? "Loading..." : "Show more conversations"}
        </button>
      ) : null}
    </>
  );
}
