"use client";

import { ReactNode, useState } from "react";
import { MessageForm } from "@/components/chats/message-form";
import { Dialog } from "@/components/ui/dialog";
import Link from "@/components/ui/link";
import type { ChatAccess, SentMessage } from "@/lib/chats";

/** The button that had the focus is gone, so the keyboard goes on from here. */
const focusOn = (element: HTMLElement | null) => element?.focus();

/** Opens the conversation about an order, or starts it. */
export function WriteTo({
  access,
  chatId,
  children,
  name,
  onSend,
  title
}: {
  access: ChatAccess;
  /** Undefined or null until someone writes. */
  chatId?: string | null;
  children: ReactNode;
  name: string;
  onSend: (text: string) => Promise<SentMessage>;
  title: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [startedId, setStartedId] = useState("");
  const id = chatId ?? startedId;

  if (id) {
    return (
      <Link className="link py-1 text-sm" href={`${access.page}/${id}`} ref={startedId ? focusOn : undefined}>
        {children}
      </Link>
    );
  }

  return (
    <>
      <button className="link py-1 text-sm" onClick={() => setIsOpen(true)} type="button">
        {children}
      </button>
      {isOpen ? (
        <WriteDialog
          name={name}
          onClose={(sent) => {
            setIsOpen(false);
            setStartedId(sent?.chatId ?? "");
          }}
          onSend={onSend}
          page={access.page}
          title={title}
        />
      ) : null}
    </>
  );
}

/** Asks for the first message, and says where the answer comes. */
export function WriteDialog({
  answer = "You get an email when they answer.",
  name,
  onClose,
  onSend,
  page,
  title
}: {
  answer?: string;
  name: string;
  onClose: (sent: SentMessage | null) => void;
  onSend: (text: string) => Promise<SentMessage>;
  page: string;
  title: string;
}) {
  const [sent, setSent] = useState<SentMessage | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function send(text: string) {
    setIsSending(true);

    try {
      setSent(await onSend(text));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <Dialog isBusy={isSending} onClose={() => onClose(sent)} title={sent ? "Sent" : title}>
      {sent ? (
        <div className="mt-3 grid gap-5">
          <p className="outline-none" ref={focusOn} role="status" tabIndex={-1}>
            Your message is with {name}. {answer}
          </p>
          <div className="flex flex-wrap items-center gap-6">
            <Link className="btn" href={`${page}/${sent.chatId}`}>
              See the conversation
            </Link>
            <button className="link" onClick={() => onClose(sent)} type="button">
              Close
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5">
          <MessageForm label="Your message" onSend={send} />
        </div>
      )}
    </Dialog>
  );
}
