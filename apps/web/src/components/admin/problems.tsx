"use client";

import { useCallback, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { useAuth } from "@/components/auth/auth-provider";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { usePages } from "@/components/ui/use-pages";
import { formatCount, formatDateTime, messageFrom } from "@/lib/format";
import { getProblems, Problem, solveProblem } from "@/lib/problems";

const kinds: Record<Problem["kind"], { text: string; title: string }> = {
  REQUEST: { title: "We couldn’t do what someone asked", text: "They saw that something went wrong, and that it wasn’t them." },
  BACKGROUND: { title: "Something the shop does by itself didn’t work", text: "Most of these are tried again without you, such as an email that didn’t go out." },
  PAGE: { title: "A page didn’t work", text: "Someone opened it and saw an apology instead, or a part of it stopped." }
};

/** What went wrong in the shop, for an administrator and whoever repairs it. */
export function Problems() {
  const { accessToken } = useAuth();
  const { refresh } = useAdmin();
  const { change, error, isLoading, news, reload, showMore, shown } = usePages(
    useCallback((page: number) => getProblems(accessToken, page), [accessToken]),
    "We couldn’t load the problems. Please try again."
  );
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");

  async function solve({ id }: Problem) {
    setBusy(id);
    setFailure("");

    try {
      await change(solveProblem(accessToken!, id), "Gone. If it happens again, it comes back here.");
      await refresh();
    } catch (caught) {
      setFailure(messageFrom(caught, "We couldn’t save that. Please try again."));
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <PageHead title="Problems">
        <p>What went wrong in the shop. We don’t keep who it happened to. Show this page to whoever repairs the shop, and say here when it’s solved. What doesn’t happen for 30 days goes away by itself.</p>
      </PageHead>
      {failure ? (
        <Notice className="mt-6">{failure}</Notice>
      ) : news ? (
        <Notice className="mt-6" tone={news.tone}>
          {news.text}
        </Notice>
      ) : null}
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {!shown && isLoading ? <Loading>Loading the problems...</Loading> : null}
      {shown?.items.length ? (
        <ul aria-busy={isLoading} className="mt-6 max-w-3xl border-b border-line">
          {shown.items.map((problem) => (
            <ProblemRow isBusy={busy !== ""} key={problem.id} onSolve={() => void solve(problem)} problem={problem} />
          ))}
        </ul>
      ) : shown ? (
        <div className="mt-6">
          <Empty title="Nothing is wrong">When something goes wrong in the shop, it shows up here, and we email every administrator.</Empty>
        </div>
      ) : null}
      {shown?.hasMore ? (
        <button className="btn btn-outline btn-small mt-8" disabled={isLoading} onClick={() => void showMore()} type="button">
          {isLoading ? "Loading..." : "Show more problems"}
        </button>
      ) : null}
    </>
  );
}

function ProblemRow({ isBusy, onSolve, problem }: { isBusy: boolean; onSolve: () => void; problem: Problem }) {
  const { count, firstAt, kind, lastAt, message, place } = problem;
  const { text, title } = kinds[kind];

  return (
    <li className="border-t border-line py-5">
      <h2 className="text-xl">{title}</h2>
      <p className="mt-1 text-sm text-muted">
        {count === 1 ? `Once, on ${formatDateTime(lastAt)}.` : `${formatCount(count)} times, the last one on ${formatDateTime(lastAt)} and the first on ${formatDateTime(firstAt)}.`}
      </p>
      <p className="mt-3 max-w-xl">{text}</p>
      {/* In English for whoever repairs it, whatever language the page is translated to. */}
      <pre className="mt-3 whitespace-pre-wrap break-words bg-linen px-4 py-3 text-sm" translate="no">
        {place}
        {message ? `\n${message}` : null}
      </pre>
      <button className="btn btn-outline btn-small mt-4" disabled={isBusy} onClick={onSolve} type="button">
        It’s solved<span className="sr-only"> ({place})</span>
      </button>
    </li>
  );
}
