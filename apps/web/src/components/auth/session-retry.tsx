"use client";

import { accountButtonClass } from "./account-card";
import { useAuth } from "./auth-provider";

/** Goes where the page would ask for a sign-in, when the API couldn’t say whether the person is signed in. */
export function SessionRetry({ lead }: { lead?: string }) {
  const { isLoading, retrySession } = useAuth();

  return (
    <>
      <p className="mt-3 text-sm leading-relaxed text-stone-600" role="alert">
        {lead} The marketplace isn’t answering. Check your connection, wait a minute, then try again.
      </p>
      <button className={`mt-6 ${accountButtonClass}`} disabled={isLoading} onClick={retrySession} type="button">
        {isLoading ? "Trying again..." : "Try again"}
      </button>
    </>
  );
}

export function SessionRetryCard({ lead, title }: { lead?: string; title: string }) {
  return (
    <div className="rounded-3xl border border-stone-200 bg-white p-8 shadow-sm">
      <div className="max-w-md">
        <h1 className="text-3xl font-extrabold tracking-tight text-stone-950">{title}</h1>
        <SessionRetry lead={lead} />
      </div>
    </div>
  );
}
