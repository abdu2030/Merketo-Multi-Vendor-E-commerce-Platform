"use client";

import { useCallback, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { ChatReports } from "@/components/admin/chat-reports";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import { MessageList } from "@/components/chats/message-list";
import Link from "@/components/ui/link";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { ChatDecision, decideChat, readReportedChat } from "@/lib/chats";
import { messageFrom } from "@/lib/format";

/** Each way to decide, with what the dialog asks before it happens. */
const decisions: Record<ChatDecision, { action: string; done: string; label: string; needsReason: boolean; text: string; title: string }> = {
  KEEP: {
    action: "Yes, keep it open",
    done: "Kept open. The reports are gone, and we can’t read it any more.",
    label: "Keep it open",
    needsReason: false,
    text: "They can go on writing, and the reports go away. Nobody gets an email. You can’t read it any more, unless someone reports it again.",
    title: "Keep this conversation open?"
  },
  CLOSE: {
    action: "Close it",
    done: "Closed. The buyer and the stall get an email with your reason.",
    label: "Close it",
    needsReason: true,
    text: "Nobody can write in it any more. The buyer and the stall can still read it, and get an email with your reason. You can open it again later.",
    title: "Close this conversation?"
  },
  OPEN: {
    action: "Yes, open it again",
    done: "It’s open again.",
    label: "Open it again",
    needsReason: false,
    text: "The buyer and the stall can write to each other again. You can’t read it any more, unless someone reports it again.",
    title: "Open this conversation again?"
  }
};

/** What a buyer and a stall wrote to each other, after one of them reported it. */
export function AdminChat({ id }: { id: string }) {
  const { accessToken, user } = useAuth();
  const { refresh } = useAdmin();
  const { change, data: chat, error, isLoading, reload } = useOwnData(
    useCallback((token: string) => readReportedChat(token, id), [id]),
    "We couldn’t load the conversation. Please try again."
  );
  const [open, setOpen] = useState<ChatDecision | null>(null);
  const [done, setDone] = useState("");
  const [isLoadingEarlier, setIsLoadingEarlier] = useState(false);
  const [problem, setProblem] = useState("");
  const back = (
    <Link className="mb-2 inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href="/dashboard/admin/messages">
      Reported messages
    </Link>
  );

  async function decide(reason?: string) {
    await decideChat(accessToken!, id, open!, reason);
    setDone(decisions[open!].done);
    setOpen(null);
    void refresh();
  }

  async function showEarlier() {
    setIsLoadingEarlier(true);
    setProblem("");

    try {
      const earlier = await readReportedChat(accessToken!, id, chat!.messages[0].id);
      change((current) => current && { ...current, hasEarlier: earlier.hasEarlier, messages: [...earlier.messages, ...current.messages] });
    } catch (caught) {
      setProblem(messageFrom(caught, "We couldn’t load them. Please try again."));
    } finally {
      setIsLoadingEarlier(false);
    }
  }

  if (!chat) {
    return (
      <>
        {back}
        <PageHead title="Conversation" />
        {isLoading ? (
          <Loading>Loading the conversation...</Loading>
        ) : (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void reload()} type="button">
              Try again
            </button>
          </Notice>
        )}
      </>
    );
  }

  return (
    <>
      {back}
      <PageHead title={`${chat.buyerName} and ${chat.stall.name}`}>
        <p>
          About{" "}
          {chat.about.orderId ? (
            <Link className="link text-ink" href={`/dashboard/admin/orders/${chat.about.orderId}`}>
              {chat.about.name}
            </Link>
          ) : (
            chat.about.name
          )}
        </p>
      </PageHead>
      {done ? (
        <Notice className="mt-6 max-w-2xl" tone="good">
          {done}
        </Notice>
      ) : (
        <div className="max-w-2xl">
          <ChatReports chat={chat} />
          <div className="mt-8">
            {chat.hasEarlier ? (
              <button className="link mb-4 text-sm" disabled={isLoadingEarlier} onClick={() => void showEarlier()} type="button">
                {isLoadingEarlier ? "Loading..." : "Show earlier messages"}
              </button>
            ) : null}
            {problem ? <Notice className="mb-4">{problem}</Notice> : null}
            <MessageList messages={chat.messages} names={{ BUYER: chat.buyerName, STALL: chat.stall.name }} />
          </div>
          {user?.role === "ADMIN" ? (
            <div className="mt-8 flex flex-wrap gap-3 border-t border-line pt-6">
              {(chat.closedFor === null ? (["KEEP", "CLOSE"] as const) : (["OPEN"] as const)).map((decision) => (
                <button className="btn btn-outline btn-small" key={decision} onClick={() => setOpen(decision)} type="button">
                  {decisions[decision].label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}
      {open ? <DecisionDialog {...decisions[open]} onClose={() => setOpen(null)} onDecide={decide} /> : null}
    </>
  );
}
