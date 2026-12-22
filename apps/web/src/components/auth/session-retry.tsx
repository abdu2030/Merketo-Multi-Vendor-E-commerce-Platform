"use client";

import { accountButtonClass } from "./account-card";
import { useAuth } from "./auth-provider";

/** Goes where the page would ask for a sign-in, when the API couldn’t say whether the person is signed in. */
export function SessionRetry() {
  const { isLoading, retrySession } = useAuth();

  return (
    <>
      <p className="mt-3 text-sm leading-relaxed text-stone-600" role="alert">
        The marketplace isn’t answering. Check your connection, wait a minute, then try again.
      </p>
      <button className={`mt-6 ${accountButtonClass}`} disabled={isLoading} onClick={retrySession} type="button">
        {isLoading ? "Trying again..." : "Try again"}
      </button>
    </>
  );
}
