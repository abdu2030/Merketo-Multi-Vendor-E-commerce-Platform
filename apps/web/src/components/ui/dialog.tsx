"use client";

import { ReactNode, useId, useLayoutEffect, useRef } from "react";
import { Close } from "@/components/ui/icons";
import { moveTo, partsAround, PAUSE_MS } from "@/components/ui/move-to";

const sizes = {
  // The way out stays on the screen. A phone has no Escape key.
  full: { dialog: "m-0 h-dvh max-h-none w-full max-w-none", head: "sticky -top-6 z-20 -mx-6 -mt-6 border-b border-line bg-paper px-6 py-3 sm:-top-8 sm:-mx-8 sm:-mt-8 sm:px-8" },
  page: { dialog: "m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl shadow-menu", head: "" }
};

/**
 * The browser's own dialog, so the keyboard stays inside it and Escape closes it.
 * While it is busy it stays open, so that nobody misses how it ended.
 */
export function Dialog({
  children,
  isBusy = false,
  onClose,
  size = "page",
  title
}: {
  children: ReactNode;
  isBusy?: boolean;
  onClose: () => void;
  size?: keyof typeof sizes;
  title: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // An ordinary effect would close it after it has left the page, too late to give the focus back to the button that opened it.
  useLayoutEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    const around = partsAround(opener);
    element?.showModal();

    return () => {
      element?.close();

      // The browser gives the keyboard back to the button that opened it. That can be gone by now, and its row too.
      setTimeout(() => {
        if (!opener?.isConnected && document.activeElement === document.body) {
          moveTo(around.find(({ isConnected }) => isConnected) ?? document.querySelector("h1"), { preventScroll: true });
        }
      }, PAUSE_MS);
    };
  }, []);

  return (
    <dialog
      aria-labelledby={titleId}
      className={`${sizes[size].dialog} overflow-y-auto bg-paper p-6 text-ink sm:p-8`}
      onCancel={(event) => {
        event.preventDefault();
        if (!isBusy) onClose();
      }}
      ref={dialog}
    >
      <div className={`flex items-start justify-between gap-6 ${sizes[size].head}`}>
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
