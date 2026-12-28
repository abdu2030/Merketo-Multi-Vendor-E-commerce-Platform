"use client";

import { useCallback, useEffect, useState } from "react";
import { useOnReturn } from "@/components/ui/use-on-return";
import { ApiError } from "@/lib/api";
import { ChatAccess, ChatMessages, ChatSummary, getChat, markChatRead, writeMessage } from "@/lib/chats";
import { messageFrom } from "@/lib/format";

/** How often the page looks for new messages. */
const LOOK_AGAIN_MS = 20_000;

type Shown = ChatSummary & ChatMessages;

/**
 * One conversation that keeps up with what the other side writes. What is new counts as read while the end of it is on the screen.
 * Keep `access` the same between renders.
 */
export function useChat(access: ChatAccess, id: string, showsEnd: boolean) {
  const [chat, setChat] = useState<Shown | null>(null);
  const [problem, setProblem] = useState<{ isUnknown: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await getChat(access, id);
      setChat((current) => (current ? addNew(current, next) : next));
      setProblem(null);
    } catch (caught) {
      // It only shows while there is nothing on the page. Otherwise the next look can go better.
      setProblem({ isUnknown: caught instanceof ApiError && caught.status === 404, text: messageFrom(caught, "Check your connection, wait a minute, then try again.") });
    }
  }, [access, id]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => (document.hidden ? undefined : void load()), LOOK_AGAIN_MS);

    return () => clearInterval(timer);
  }, [load]);

  useOnReturn(load);

  useEffect(() => {
    // Someone who has this page open behind another one hasn't read it yet.
    if (chat?.isUnread && showsEnd && !document.hidden) {
      const { id: newest } = chat.messages[chat.messages.length - 1];
      void markChatRead(access, id, newest).then(
        () => setChat((current) => (current?.messages.at(-1)?.id === newest ? { ...current, isUnread: false } : current)),
        () => undefined
      );
    }
  }, [access, chat, id, showsEnd]);

  async function write(text: string) {
    try {
      const { message } = await writeMessage(access, id, text);
      setChat((current) => current && { ...current, messages: inOrder([...current.messages, message]) });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        void load();
      }

      throw caught;
    }
  }

  async function showEarlier() {
    const earlier = await getChat(access, id, chat!.messages[0].id);
    setChat((current) => current && { ...current, hasEarlier: earlier.hasEarlier, messages: inOrder([...earlier.messages, ...current.messages]) });
  }

  return { chat, load, problem, showEarlier, write };
}

/** What is new goes below what is on the page. After a long time away there can be a gap between them, and then it starts over. */
function addNew(current: Shown, next: Shown): Shown {
  const isJoined = next.messages.some(({ id }) => current.messages.some((message) => message.id === id));

  return isJoined ? { ...next, hasEarlier: current.hasEarlier, messages: inOrder([...current.messages, ...next.messages]) } : next;
}

function inOrder(messages: Shown["messages"]) {
  const byId = new Map(messages.map((message) => [message.id, message]));

  return [...byId.values()].sort((one, other) => one.writtenAt.localeCompare(other.writtenAt));
}
