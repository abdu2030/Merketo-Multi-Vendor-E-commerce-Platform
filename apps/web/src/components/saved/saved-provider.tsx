"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Close } from "@/components/ui/icons";
import { messageFrom } from "@/lib/format";
import { addSaved, getSaved, MOST_ON_DEVICE, readSavedHere, removeSaved, watchSavedHere, writeSavedHere } from "@/lib/saved";

const MESSAGE_MS = 6000;

type Saved = {
  /** The latest first. */
  ids: string[];
  /** False while we find out whose list it is and what is on it. */
  isReady: boolean;
  /** The list in the account couldn't be loaded, so `ids` only holds what was saved since. */
  hasFailed: boolean;
  retry: () => void;
  toggle: (productId: string) => void;
};

const SavedContext = createContext<Saved | null>(null);

/** Keeps what people save: on their device until they sign in, and in their account from then on. */
export function SavedProvider({ children }: { children: ReactNode }) {
  const { accessToken, isLoading } = useAuth();
  const isOnSavedPage = usePathname() === "/saved";
  const [ids, setIds] = useState<string[]>([]);
  /** The sign-in that `ids` belongs to. Null is nobody's, and undefined means it hasn't been read yet. */
  const [loadedFor, setLoadedFor] = useState<string | null>();
  const [hasFailed, setHasFailed] = useState(false);
  const [message, setMessage] = useState<{ isProblem?: boolean; text: string } | null>(null);
  const loadNumber = useRef(0);
  /** What was pressed since the list started loading, which the answer may not know about yet. */
  const pressed = useRef(new Map<string, boolean>());
  const lastRequest = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(async () => {
    const thisLoad = ++loadNumber.current;
    const onDevice = readSavedHere();
    let list = onDevice;
    let failed = false;

    pressed.current.clear();
    setIds(onDevice);

    if (accessToken) {
      try {
        list = (await (onDevice.length ? addSaved(accessToken, onDevice) : getSaved(accessToken))).productIds;
        writeSavedHere(readSavedHere().filter((id) => !onDevice.includes(id)));
      } catch {
        failed = true;
      }

      // Someone has signed in or out meanwhile.
      if (loadNumber.current !== thisLoad) {
        return;
      }
    }

    setIds([...pressed.current].reduce((current, [id, isSaved]) => change(current, id, isSaved), list));
    setHasFailed(failed);
    setLoadedFor(accessToken);
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => (accessToken ? undefined : watchSavedHere(() => setIds(readSavedHere()))), [accessToken]);

  useEffect(() => {
    // Good news goes away by itself, because the heart says it too. A problem waits until someone has read it.
    if (!message || message.isProblem) {
      return;
    }

    const timer = setTimeout(() => setMessage(null), MESSAGE_MS);

    return () => clearTimeout(timer);
  }, [message]);

  const toggle = useCallback(
    (productId: string) => {
      const isSaved = !ids.includes(productId);
      const show = (next: boolean) => {
        pressed.current.set(productId, next);
        setIds((current) => change(current, productId, next));
      };
      const confirmed = isSaved && !isOnSavedPage ? { text: "Saved." } : null;

      if (!accessToken) {
        const onDevice = change(readSavedHere(), productId, isSaved);

        if (onDevice.length > MOST_ON_DEVICE) {
          setMessage({ isProblem: true, text: `Sign in to save more than ${MOST_ON_DEVICE} things.` });
        } else if (!writeSavedHere(onDevice)) {
          setMessage({ isProblem: true, text: "Your browser won’t let us keep a list. Sign in to save things." });
        } else {
          show(isSaved);
          setMessage(confirmed);
        }

        return;
      }

      // The heart changes right away, and changes back if it didn't work.
      show(isSaved);
      setMessage(confirmed);

      // One after the other, so pressing twice ends the way the shopper left it.
      lastRequest.current = lastRequest.current.then(async () => {
        try {
          const { productIds } = await (isSaved ? addSaved(accessToken, [productId]) : removeSaved(accessToken, productId));

          if (productIds.includes(productId) !== isSaved) {
            throw new Error("We couldn’t save that. Your list may be full, or the stall may have removed it.");
          }
        } catch (caught) {
          if (pressed.current.get(productId) === isSaved) {
            show(!isSaved);
            setMessage({ isProblem: true, text: messageFrom(caught, "We couldn’t change your list. Please try again.") });
          }
        }
      });
    },
    [accessToken, ids, isOnSavedPage]
  );

  const value = useMemo(
    () => ({ hasFailed, ids, isReady: !isLoading && loadedFor === accessToken, retry: () => void load(), toggle }),
    [accessToken, hasFailed, ids, isLoading, load, loadedFor, toggle]
  );

  return (
    <SavedContext value={value}>
      {children}
      {/* Above the button that stays at the bottom of a phone's screen. */}
      <div className="on-dark pointer-events-none fixed inset-x-4 bottom-24 z-20 flex justify-center lg:bottom-6" role="status">
        {message ? (
          <p className="pointer-events-auto rounded bg-ink px-5 py-3 text-paper shadow-menu">
            {message.text}{" "}
            {message.isProblem ? (
              <button aria-label="Close" className="-my-1 -mr-2 ml-1 p-1 align-middle" onClick={() => setMessage(null)} type="button">
                <Close size={20} />
              </button>
            ) : (
              <Link className="link" href="/saved" onClick={() => setMessage(null)}>
                See your list
              </Link>
            )}
          </p>
        ) : null}
      </div>
    </SavedContext>
  );
}

export function useSaved() {
  const saved = useContext(SavedContext);

  if (!saved) {
    throw new Error("Put this inside SavedProvider.");
  }

  return saved;
}

function change(ids: string[], productId: string, isSaved: boolean) {
  const others = ids.filter((id) => id !== productId);

  return isSaved ? [productId, ...others] : others;
}
