"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useLeaveWarning } from "@/components/ui/use-leave-warning";
import { ApiError } from "@/lib/api";
import { messageFrom } from "@/lib/format";

/** Keep these the same between renders. */
type How<Settings, Form> = {
  get: (accessToken: string) => Promise<Settings>;
  /** Refused with 409 when `from` isn't what is saved any more. */
  put: (accessToken: string, from: Settings, to: Settings) => Promise<Settings>;
  toForm: (settings: Settings) => Form;
  problems: { load: string; save: string };
};

/** Settings that an administrator changes on one page and saves together, as typed until then. What someone else saved in the meantime is never undone. */
export function useSettings<Settings, Form>({ get, problems, put, toForm }: How<Settings, Form>) {
  const { accessToken } = useAuth();
  const [shown, setShown] = useState<{ form: Form; saved: Settings } | null>(null);
  const [error, setError] = useState("");
  const [state, setState] = useState<"DONE" | "OUTDATED" | "SAVING" | null>(null);

  const show = useCallback((saved: Settings) => setShown({ form: toForm(saved), saved }), [toForm]);

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      show(await get(accessToken));
      setState(null);
    } catch (caught) {
      setError(messageFrom(caught, problems.load));
    }
  }, [accessToken, get, problems, show]);

  useEffect(() => {
    void load();
  }, [load]);

  useLeaveWarning(Boolean(shown && JSON.stringify(shown.form) !== JSON.stringify(toForm(shown.saved))));

  /** Whether it worked. */
  async function save(next: Settings) {
    if (!accessToken || !shown) {
      return false;
    }

    setState("SAVING");

    try {
      show(await put(accessToken, shown.saved, next));
      setState("DONE");
      return true;
    } catch (caught) {
      setState(caught instanceof ApiError && caught.status === 409 ? "OUTDATED" : null);
      setError(messageFrom(caught, problems.save));
      return false;
    }
  }

  return {
    change: (form: Form) => {
      setState((now) => (now === "DONE" ? null : now));
      setShown((now) => now && { ...now, form });
    },
    /** What we said about the last time that they saved goes away. */
    clear: () => {
      setError("");
      setState(null);
    },
    error,
    load,
    save,
    shown,
    state
  };
}
