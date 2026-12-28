"use client";

import { useState } from "react";
import { ReportDialog, Reported } from "@/components/ui/report-dialog";
import { ChatAccess, chatReportReasons, reportChat } from "@/lib/chats";

/** Lets either side ask us to look at a conversation. Until then, we don't read it. */
export function ReportChat({ access, id, name }: { access: ChatAccess; id: string; name: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isSent, setIsSent] = useState(false);

  if (isSent) {
    return <Reported className="mt-5" />;
  }

  return (
    <>
      <button className="mt-5 py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" onClick={() => setIsOpen(true)} type="button">
        Report this conversation
      </button>
      {isOpen ? (
        <ReportDialog
          onClose={() => setIsOpen(false)}
          onReport={async (report) => {
            await reportChat(access, id, report);
            setIsSent(true);
          }}
          reasons={chatReportReasons}
          title="What is wrong with this conversation?"
        >
          We only read what you and {name} wrote after one of you reports it, or when we have to decide about a return or a missing parcel. When it breaks our rules, we close the conversation.
        </ReportDialog>
      ) : null}
    </>
  );
}
