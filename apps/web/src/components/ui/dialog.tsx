"use client";

import { ReactNode, useId, useLayoutEffect, useRef } from "react";
import { Close } from "@/components/ui/icons";

/**
 * The browser's own dialog, so the keyboard stays inside it and Escape closes it.
 * While it is busy it stays open, so that nobody misses how it ended.
 */
export function Dialog({ children, isBusy = false, onClose, title }: { children: ReactNode; isBusy?: boolean; onClose: () => void; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // An ordinary effect would close it after it has left the page, too late to give the focus back to the button that opened it.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();

    return () => element?.close();
  }, []);

  return (
    <dialog
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto bg-paper p-6 text-ink shadow-menu sm:p-8"
      onCancel={(event) => {
        event.preventDefault();
        if (!isBusy) onClose();
      }}
      ref={dialog}
    >
      <div className="flex items-start justify-between gap-6">
        <h2 className="min-w-0 break-words text-2xl" id={titleId}>
          {title}
        </h2>
        <button aria-label="Close" className="-m-2 p-2 hover:bg-linen" disabled={isBusy} onClick={onClose} type="button">
          <Close />
        </button>
      </div>
      {children}
    </dialog>
  );
}
