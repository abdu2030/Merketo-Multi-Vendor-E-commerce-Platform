"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { Details } from "@/components/admin/details";
import { useAuth } from "@/components/auth/auth-provider";
import { Dialog } from "@/components/ui/dialog";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import {
  AdminSellerApplication,
  decideSellerApplication,
  getPendingSellerApplications,
  SellerDecision
} from "@/lib/admin-seller-applications";
import { formatDate, formatDateTime, messageFrom, plural } from "@/lib/format";

const decisions: Record<SellerDecision, { action: string; done: string; text: string; title: string }> = {
  approve: {
    action: "Approve",
    done: "is approved.",
    text: "They can set up their stall now. It opens once it has a photo, delivery prices, payout details and a first product.",
    title: "Approve"
  },
  reject: {
    action: "Turn down",
    done: "wasn’t accepted.",
    text: "They’ll see your reason, and they can apply again.",
    title: "Turn down"
  },
  suspend: {
    action: "Suspend",
    done: "is suspended.",
    text: "They can’t sell, and they’ll see your reason.",
    title: "Suspend"
  }
};

/** With `openId`, that application is open at once. */
export function StallApplications({ openId }: { openId?: string }) {
  const { accessToken } = useAuth();
  const { refresh } = useAdmin();
  const [applications, setApplications] = useState<AdminSellerApplication[] | null>(null);
  const [opened, setOpened] = useState<AdminSellerApplication | null>(null);
  const [deciding, setDeciding] = useState<{ application: AdminSellerApplication; decision: SellerDecision } | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [isGone, setIsGone] = useState(false);

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      const pending = await getPendingSellerApplications(accessToken);
      const wanted = pending.find(({ id }) => id === openId);
      setApplications(pending);
      setOpened(wanted ?? null);
      setIsGone(Boolean(openId && !wanted));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the applications. Please try again."));
    }
  }, [accessToken, openId]);

  useEffect(() => {
    void load();
  }, [load]);

  function startDecision(application: AdminSellerApplication, decision: SellerDecision) {
    setOpened(null);
    setIsGone(false);
    setDone("");
    setDeciding({ application, decision });
  }

  async function decide(reason?: string) {
    if (!accessToken || !deciding) {
      return;
    }

    const { application, decision } = deciding;
    await decideSellerApplication(application.id, decision, accessToken, reason);
    setApplications((current) => current?.filter(({ id }) => id !== application.id) ?? null);
    setDeciding(null);
    setDone(`${application.storeName} ${decisions[decision].done}`);
    void refresh();
  }

  return (
    <>
      <PageHead title={applications?.length ? `${plural(applications.length, "stall application")}` : "Stall applications"} />
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void load()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {isGone ? (
        <Notice className="mt-6" tone="note">
          Someone has already decided about that application.
        </Notice>
      ) : null}
      {done ? (
        <Notice className="mt-6" tone="good">
          {done}
        </Notice>
      ) : null}

      {applications?.length ? (
        <ul className="mt-6 border-b border-line">
          {applications.map((application) => (
            <li className="grid items-center gap-x-8 gap-y-3 border-t border-line py-4 lg:grid-cols-[minmax(0,1fr)_220px_auto]" key={application.id}>
              <div className="min-w-0">
                <h2 className="break-words font-sans text-base font-medium tracking-normal">{application.storeName}</h2>
                <p className="line-clamp-2 break-words text-sm text-muted">{application.storeDescription}</p>
              </div>
              <div className="min-w-0 text-sm text-muted">
                <p className="truncate">{application.user.fullName}</p>
                <p>Sent {formatDate(application.createdAt)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <button
                  aria-label={`Read ${application.storeName}’s application`}
                  className="btn btn-outline btn-small"
                  onClick={() => setOpened(application)}
                  type="button"
                >
                  Read
                </button>
                <button aria-label={`Approve ${application.storeName}`} className="btn btn-small" onClick={() => startDecision(application, "approve")} type="button">
                  Approve
                </button>
                <button
                  aria-label={`Turn down ${application.storeName}`}
                  className="link py-2 text-sm"
                  onClick={() => startDecision(application, "reject")}
                  type="button"
                >
                  Turn down
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : applications ? (
        <div className="mt-6">
          <Empty title="Every application has an answer">New ones show up here as soon as someone applies.</Empty>
        </div>
      ) : error ? null : (
        <Loading>Loading applications...</Loading>
      )}

      {opened ? (
        <Dialog onClose={() => setOpened(null)} title={opened.storeName}>
          <p className="my-5 whitespace-pre-line break-words">{opened.storeDescription}</p>
          <Details
            rows={[
              ["From", `${opened.user.fullName}\n${opened.user.email}`],
              ["Phone", opened.phone],
              ["Address", opened.address],
              ["Document", <BusinessDocument key="document" value={opened.businessDocument} />],
              ["Sent", formatDateTime(opened.createdAt)]
            ]}
          />
          <div className="mt-6 flex flex-wrap items-center gap-6">
            <button className="btn" onClick={() => startDecision(opened, "approve")} type="button">
              Approve
            </button>
            <button className="link" onClick={() => startDecision(opened, "reject")} type="button">
              Turn down
            </button>
            <button className="link" onClick={() => startDecision(opened, "suspend")} type="button">
              Suspend
            </button>
          </div>
        </Dialog>
      ) : null}

      {deciding ? (
        <DecisionDialog
          action={decisions[deciding.decision].action}
          needsReason={deciding.decision !== "approve"}
          onClose={() => setDeciding(null)}
          onDecide={decide}
          text={decisions[deciding.decision].text}
          title={`${decisions[deciding.decision].title} ${deciding.application.storeName}?`}
        />
      ) : null}
    </>
  );
}

/** Applicants type this address themselves, so only a plain web address becomes a link. */
function BusinessDocument({ value }: { value?: string | null }) {
  if (!value) {
    return <>Not added</>;
  }

  return /^https?:\/\//i.test(value) ? (
    <a className="link break-all" href={value} rel="noreferrer nofollow" target="_blank">
      {value}
    </a>
  ) : (
    <span className="break-all">{value}</span>
  );
}
