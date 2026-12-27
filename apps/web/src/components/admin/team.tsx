"use client";

import { FormEvent, useState } from "react";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import { Field } from "@/components/ui/field";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { problemsFrom } from "@/lib/format";
import { addToTeam, getTeam, takeOffTeam, TeamMember } from "@/lib/team";

/** Who runs the marketplace, and who helps buyers. Administrators are set up on the server. */
export function Team() {
  const { accessToken } = useAuth();
  const { data: team, error, isLoading, reload } = useOwnData(getTeam, "We couldn’t load the team. Please try again.");
  const [leaving, setLeaving] = useState<TeamMember | null>(null);
  const [email, setEmail] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [news, setNews] = useState<{ text: string; tone: "good" | "problem" } | null>(null);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsAdding(true);
    setNews(null);

    try {
      await addToTeam(accessToken!, email.trim());
      setNews({ text: `${email.trim()} is in the team now. We sent them an email about it.`, tone: "good" });
      setEmail("");
      await reload();
    } catch (caught) {
      setNews({ text: problemsFrom(caught, "We couldn’t add them. Please try again."), tone: "problem" });
    } finally {
      setIsAdding(false);
    }
  }

  async function takeOff() {
    await takeOffTeam(accessToken!, leaving!.id);
    setNews({ text: `${leaving!.fullName} can’t see orders or messages any more.`, tone: "good" });
    setLeaving(null);
    await reload();
  }

  return (
    <>
      <PageHead title="Team">
        Support staff can look up every order, and read the conversations that someone reported or that belong to a return we decide about. They can’t give money back, decide anything, or see payouts and sales.
      </PageHead>
      {news ? (
        <Notice className="mt-6 max-w-2xl" tone={news.tone}>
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
      {!team && isLoading ? <Loading>Loading the team...</Loading> : null}
      {team ? (
        <ul aria-busy={isLoading} className="mt-6 max-w-2xl border-b border-line">
          {team.people.map((person) => (
            <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line py-4" key={person.id}>
              <span className="min-w-0 break-words">
                <span className="block font-medium">{person.fullName}</span>
                <span className="block text-sm text-muted">{person.email}</span>
              </span>
              <span className="flex items-baseline gap-5 text-sm">
                {person.role === "ADMIN" ? "Administrator" : "Support"}
                {person.role === "SUPPORT" ? (
                  <button className="link py-1" onClick={() => setLeaving(person)} type="button">
                    Take off the team<span className="sr-only">: {person.fullName}</span>
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <section aria-labelledby="add" className="mt-10 max-w-2xl">
        <h2 className="text-2xl" id="add">
          Add someone
        </h2>
        <p className="mt-2">They need a buyer’s account with a confirmed email address, and no stall. We email them a code each time they sign in.</p>
        <form className="mt-5 flex flex-wrap items-end gap-3" onSubmit={add}>
          <Field className="min-w-0 flex-1 basis-64" label="Their email address">
            <input autoComplete="off" className="field h-11" maxLength={254} onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
          </Field>
          <button className="btn h-11 px-5" disabled={isAdding} type="submit">
            {isAdding ? "Adding..." : "Add to support"}
          </button>
        </form>
      </section>

      {leaving ? (
        <DecisionDialog
          action="Take them off"
          needsReason={false}
          onClose={() => setLeaving(null)}
          onDecide={takeOff}
          text="They are signed out everywhere, and can’t see orders or messages any more. They keep their account as a buyer."
          title={`Take ${leaving.fullName} off the team?`}
        />
      ) : null}
    </>
  );
}
