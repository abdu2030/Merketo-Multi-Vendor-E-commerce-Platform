"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { messageFrom } from "@/lib/format";

/**
 * Something that only this account can see, with a way to ask for it again. What is on the page stays until the new answer is there.
 * It starts over when `get` changes, so keep that the same between renders.
 */
export function useOwnData<Data>(get: (accessToken: string) => Promise<Data>, problem: string) {
  const { accessToken } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    // An older answer can arrive last, so only the newest one counts.
    const turn = ++latest.current;
    const ifLatest = (change: () => void) => (turn === latest.current ? change() : undefined);
    setIsLoading(true);

    try {
      const next = await get(accessToken);
      ifLatest(() => {
        setData(next);
        setError("");
      });
    } catch (caught) {
      ifLatest(() => setError(messageFrom(caught, problem)));
    } finally {
      ifLatest(() => setIsLoading(false));
    }
  }, [accessToken, get, problem]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { change: setData, data, error, isLoading, reload };
}
