"use client";

import { ReactNode, useEffect, useId, useRef } from "react";
import { Close } from "@/components/ui/icons";

/** The browser's own dialog, so the keyboard stays inside it and Escape closes it. */
export function Dialog({ children, onClose, title }: { children: ReactNode; onClose: () => void; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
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
        onClose();
      }}
      ref={dialog}
    >
      <div className="flex items-start justify-between gap-6">
        <h2 className="min-w-0 break-words text-2xl" id={titleId}>
          {title}
        </h2>
        <button aria-label="Close" className="-m-2 p-2 hover:bg-linen" onClick={onClose} type="button">
          <Close />
        </button>
      </div>
      {children}
    </dialog>
  );
}
