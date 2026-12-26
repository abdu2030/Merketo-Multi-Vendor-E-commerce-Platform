import { chatReportReasons, nameOf, ReportedChat } from "@/lib/chats";
import { formatDate } from "@/lib/format";

/** Why someone wants us to look at a conversation, or why it is closed. */
export function ChatReports({ chat }: { chat: ReportedChat }) {
  return (
    <div className="mt-4 bg-linen px-4 py-3">
      {chat.closedFor === null ? (
        <ul className="grid gap-2">
          {chat.reports.map(({ createdAt, note, reason, side }) => (
            <li className="break-words" key={side}>
              <span className="font-semibold">{nameOf(chat, side)}:</span> {chatReportReasons[reason]} <span className="text-sm text-muted">{formatDate(createdAt)}</span>
              {note ? <span className="block text-sm">“{note}”</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="break-words">Why it’s closed: {chat.closedFor || "nobody wrote it down."}</p>
      )}
    </div>
  );
}
