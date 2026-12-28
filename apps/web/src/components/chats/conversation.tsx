"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { MessageForm } from "@/components/chats/message-form";
import { MessageList } from "@/components/chats/message-list";
import { ReportChat } from "@/components/chats/report-chat";
import { useChat } from "@/components/chats/use-chat";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice } from "@/components/ui/states";
import { ChatAccess, ChatMessages, ChatSummary, ChatTopic, nameOf, otherSide } from "@/lib/chats";
import { describePause } from "@/lib/named-stall";

/** What you and the other side wrote about one product or one order. */
export function Conversation({ access, backTo, id }: { access: ChatAccess; backTo: { href: string; label: string }; id: string }) {
  const [showsEnd, setShowsEnd] = useState(true);
  const { chat, load, problem, showEarlier, write } = useChat(access, id, showsEnd);
  const back = (
    <Link className="mb-2 inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href={backTo.href}>
      {backTo.label}
    </Link>
  );

  if (!chat) {
    return problem ? (
      <Empty
        action={
          <>
            {problem.isUnknown ? null : (
              <button className="btn" onClick={() => void load()} type="button">
                Try again
              </button>
            )}
            <Link className="link" href={backTo.href}>
              {backTo.label}
            </Link>
          </>
        }
        isPage
        title={problem.isUnknown ? "We couldn’t find that conversation" : "We couldn’t load your messages"}
      >
        {problem.isUnknown ? "Check the link, or go back and open it from there." : problem.text}
      </Empty>
    ) : (
      <Loading>Loading your messages...</Loading>
    );
  }

  const name = nameOf(chat, otherSide(access));
  const { pause } = chat.stall;

  return (
    <div className="max-w-3xl">
      {back}
      <h1 className="break-words text-4xl lg:text-5xl">{name}</h1>
      <About access={access} chat={chat} />
      <Messages access={access} chat={chat} name={name} onScroll={setShowsEnd} onShowEarlier={showEarlier} showsEnd={showsEnd} />
      <div className="mt-6">
        {chat.closedFor !== null ? (
          <Notice tone="note">We closed this conversation, so nobody can write in it any more.{chat.closedFor ? ` The reason: ${chat.closedFor}` : ""}</Notice>
        ) : chat.isBuyerGone ? (
          <Notice tone="note">This buyer closed their account, so nobody would read your message.</Notice>
        ) : (
          <>
            {pause && access.side === "BUYER" ? (
              <Notice className="mb-5" tone="note">
                {describePause(name, pause)} An answer can take longer.
              </Notice>
            ) : null}
            <MessageForm label={`Write to ${name}`} onSend={write} />
            <ReportChat access={access} id={id} name={name} />
          </>
        )}
      </div>
    </div>
  );
}

function About({ access, chat: { about } }: { access: ChatAccess; chat: ChatTopic }) {
  const page = about.orderId ? access.orderPage(about) : about.productSlug ? `/products/${about.productSlug}` : null;

  return (
    <div className="mt-4 flex items-center gap-4">
      {about.photo ? <Photo alt="" className="h-14 w-14 flex-none" src={about.photo} /> : null}
      <p className="min-w-0 break-words">
        About{" "}
        {page ? (
          <Link className="link" href={page}>
            {about.name}
          </Link>
        ) : (
          about.name
        )}
      </p>
    </div>
  );
}

/** Opens at the newest message, and stays where someone scrolled to. */
function Messages({
  access,
  chat: { buyerName, hasEarlier, isUnread, messages, stall },
  name,
  onScroll,
  onShowEarlier,
  showsEnd
}: {
  access: ChatAccess;
  chat: ChatSummary & ChatMessages;
  name: string;
  onScroll: (showsEnd: boolean) => void;
  onShowEarlier: () => Promise<void>;
  showsEnd: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const before = useRef({ first: "", height: 0, isAtEnd: true, last: "" });
  const theirLatest = messages.filter(({ side }) => side !== access.side).at(-1);
  const [heard] = useState(theirLatest?.id);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const latest = messages[messages.length - 1];

  useLayoutEffect(() => {
    const element = box.current!;
    const { first, height, isAtEnd, last } = before.current;
    const hasJustWritten = latest.id !== last && latest.side === access.side;

    if (isAtEnd || hasJustWritten) {
      element.scrollTop = element.scrollHeight;
    } else if (first !== messages[0].id) {
      element.scrollTop += element.scrollHeight - height;
    }

    before.current = { ...before.current, first: messages[0].id, height: element.scrollHeight, last: latest.id };
  }, [access.side, latest, messages]);

  async function showEarlier() {
    setIsLoading(true);
    setError("");

    try {
      await onShowEarlier();
      // The button can be gone now.
      box.current?.focus({ preventScroll: true });
    } catch {
      setError("We couldn’t load them. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  function showNew() {
    const element = box.current!;
    element.scrollTop = element.scrollHeight;
    // The button goes away.
    element.focus({ preventScroll: true });
  }

  return (
    <>
      <div
        aria-label="Messages"
        className="relative mt-6 max-h-[60dvh] overflow-y-auto border-y border-line py-5 pr-1 [overflow-anchor:none]"
        onScroll={({ currentTarget: { clientHeight, scrollHeight, scrollTop } }) => {
          before.current.isAtEnd = scrollHeight - clientHeight - scrollTop < 40;
          onScroll(before.current.isAtEnd);
        }}
        ref={box}
        role="region"
        tabIndex={0}
      >
        {hasEarlier ? (
          <button className="link mx-auto mb-4 block text-sm" disabled={isLoading} onClick={() => void showEarlier()} type="button">
            {isLoading ? "Loading..." : "Show earlier messages"}
          </button>
        ) : null}
        {error ? <Notice className="mb-4">{error}</Notice> : null}
        <MessageList messages={messages} names={{ BUYER: buyerName, STALL: stall.name }} yours={access.side} />
      </div>
      {isUnread && !showsEnd ? (
        <button className="btn btn-outline btn-small mt-3" onClick={showNew} type="button">
          See the new message
        </button>
      ) : null}
      <p className="sr-only" role="status">
        {theirLatest && theirLatest.id !== heard ? `New message from ${name}: ${theirLatest.text}` : ""}
      </p>
    </>
  );
}
