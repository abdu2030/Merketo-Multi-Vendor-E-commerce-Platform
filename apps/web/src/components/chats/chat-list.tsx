"use client";

import { ReactNode, useCallback } from "react";
import { StallName } from "@/components/ui/awning";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { useFirstNew } from "@/components/ui/use-first-new";
import { useOnReturn } from "@/components/ui/use-on-return";
import { usePages } from "@/components/ui/use-pages";
import { ChatAccess, ChatSummary, getChats } from "@/lib/chats";
import { formatDateTime } from "@/lib/format";

/** Every conversation of a buyer or a stall, the one with the newest message first. Keep `access` the same between renders. */
export function ChatList({ access, action, children }: { access: ChatAccess; action?: ReactNode; children: ReactNode }) {
  const { error, isLoading, reload, showMore, shown } = usePages(
    useCallback((page: number) => getChats(access, page), [access]),
    "We couldn’t load your messages. Please try again."
  );

  const { expectMore, list } = useFirstNew<HTMLUListElement>(shown?.items.length ?? 0);

  useOnReturn(reload);

  return (
    <>
      <PageHead title="Messages" />
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {!shown && isLoading ? <Loading>Loading your messages...</Loading> : null}
      {shown?.items.length ? (
        <ul aria-busy={isLoading} className="mt-6 border-b border-line" ref={list}>
          {shown.items.map((chat) => (
            <ChatRow access={access} chat={chat} key={chat.id} />
          ))}
        </ul>
      ) : shown ? (
        <div className="mt-6">
          <Empty action={action} title="No messages yet">
            {children}
          </Empty>
        </div>
      ) : null}
      {shown?.hasMore ? (
        <button
          className="btn btn-outline btn-small mt-8"
          disabled={isLoading}
          onClick={() => {
            expectMore();
            void showMore();
          }}
          type="button"
        >
          {isLoading ? "Loading..." : "Show more messages"}
        </button>
      ) : null}
    </>
  );
}

function ChatRow({ access: { page, side }, chat: { about, buyerName, id, isUnread, last, stall } }: { access: ChatAccess; chat: ChatSummary }) {
  return (
    <li className="border-t border-line">
      <Link className="group flex items-start gap-4 py-4" href={`${page}/${id}`}>
        <Photo alt="" className="h-[60px] w-[60px] flex-none" src={about.photo} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-4">
            {side === "BUYER" ? <StallName className="font-medium underline-offset-4 group-hover:underline" store={stall} /> : <span className="truncate font-medium underline-offset-4 group-hover:underline">{buyerName}</span>}
            <span className="text-sm text-muted">{formatDateTime(last.writtenAt)}</span>
          </span>
          <span className="block truncate text-sm text-muted">{about.name}</span>
          <span className="mt-1 flex items-baseline gap-3">
            <span className={`min-w-0 flex-1 truncate ${isUnread ? "font-semibold" : ""}`}>
              {last.side === side ? <span className="text-muted">You: </span> : null}
              {last.text}
            </span>
            {isUnread ? <span className="flex-none bg-green px-2 text-sm font-semibold text-paper">New</span> : null}
          </span>
        </span>
      </Link>
    </li>
  );
}
