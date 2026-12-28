import { Fragment } from "react";
import type { ChatMessage, ChatSide } from "@/lib/chats";
import { formatDate, formatTime } from "@/lib/format";

/** What two sides wrote to each other. Yours are on the right, and with nobody's side chosen each one says who wrote it. */
export function MessageList({ messages, names, yours }: { messages: ChatMessage[]; names: Record<ChatSide, string>; yours?: ChatSide }) {
  return (
    <ol className="grid gap-4">
      {messages.map(({ id, side, text, writtenAt }, index) => {
        const day = formatDate(writtenAt);
        const isYours = side === yours;

        return (
          <Fragment key={id}>
            {index && formatDate(messages[index - 1].writtenAt) === day ? null : <li className="mt-2 text-center text-sm text-muted first:mt-0">{day}</li>}
            <li className={`w-fit max-w-[88%] sm:max-w-[75%] ${isYours ? "justify-self-end" : ""}`}>
              <p className={yours ? "sr-only" : "mb-1 text-sm font-semibold"}>{isYours ? "You" : names[side]}</p>
              <p className={`whitespace-pre-line break-words px-4 py-2.5 ${isYours ? "bg-linen" : "border border-line"}`}>{text}</p>
              <p className={`mt-1 text-sm text-muted ${isYours ? "text-right" : ""}`}>{formatTime(writtenAt)}</p>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
