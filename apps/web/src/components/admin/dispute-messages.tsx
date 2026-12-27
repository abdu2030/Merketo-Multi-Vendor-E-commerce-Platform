"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { MessageList } from "@/components/chats/message-list";
import { Notice } from "@/components/ui/states";
import type { ChatMessages, ChatSide } from "@/lib/chats";
import { messageFrom } from "@/lib/format";
import { readDisputeMessages } from "@/lib/returns";

/** What the buyer and the stall wrote to each other about this order. Each look is kept, so it only happens when someone asks for it. */
export function DisputeMessages({ names, returnId }: { names: Record<ChatSide, string>; returnId: string }) {
  const { accessToken } = useAuth();
  const [shown, setShown] = useState<ChatMessages | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  // The button that was pressed may be gone, and what is new begins here.
  useEffect(() => {
    if (shown) {
      heading.current?.focus();
    }
  }, [shown]);

  async function read(before?: string) {
    setIsLoading(true);
    setProblem("");

    try {
      const { hasEarlier, messages } = await readDisputeMessages(accessToken!, returnId, before);
      setShown((current) => ({ hasEarlier, messages: before ? [...messages, ...current!.messages] : messages }));
    } catch (caught) {
      setProblem(messageFrom(caught, "We couldn’t load their messages. Please try again."));
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section aria-label="Their messages" className="mt-5 max-w-2xl border-t border-line pt-4">
      <h4 className="font-sans text-base font-semibold tracking-normal" ref={heading} tabIndex={-1}>
        What they wrote to each other
      </h4>
      {shown?.messages.length === 0 ? <p className="mt-1 text-muted">Nothing about this order.</p> : null}
      {shown ? null : <p className="mt-1 text-sm text-muted">You can read it until this is decided. We keep a record of who does.</p>}
      {!shown || shown.hasEarlier ? (
        <button className="link mt-2 py-1 text-sm" disabled={isLoading} onClick={() => void read(shown?.messages[0].id)} type="button">
          {isLoading ? "Loading..." : shown ? "Show earlier messages" : "Read their messages"}
        </button>
      ) : null}
      {problem ? <Notice className="mt-3">{problem}</Notice> : null}
      {shown?.messages.length ? (
        <div className="mt-4">
          <MessageList messages={shown.messages} names={names} />
        </div>
      ) : null}
    </section>
  );
}
