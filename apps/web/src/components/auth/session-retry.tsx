"use client";

import { useAuth } from "./auth-provider";

/** Goes where the page would ask for a sign-in, when the API couldn’t say whether the person is signed in. */
export function SessionRetry({ lead }: { lead?: string }) {
  const { isLoading, retrySession } = useAuth();

  return (
    <>
      <p className="mt-4" role="alert">
        {lead} The marketplace isn’t answering. Check your connection, wait a minute, then try again.
      </p>
      <button className="btn mt-6" disabled={isLoading} onClick={retrySession} type="button">
        {isLoading ? "Trying again..." : "Try again"}
      </button>
    </>
  );
}

export function SessionRetryCard({ lead, title }: { lead?: string; title: string }) {
  return (
    <div className="page max-w-3xl py-12 lg:py-20">
      <h1 className="text-4xl lg:text-5xl">{title}</h1>
      <SessionRetry lead={lead} />
    </div>
  );
}
