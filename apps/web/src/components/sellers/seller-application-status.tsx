"use client";

import Link from "@/components/ui/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Awning } from "@/components/ui/awning";
import { StatusText } from "@/components/ui/status";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { formatDate, messageFrom } from "@/lib/format";
import {
  SellerApplication,
  SellerApplicationStatus as Status,
  getMySellerApplication,
} from "@/lib/seller-applications";

const outcomes: Record<Status, { label: string; text: string; title: string }> = {
  PENDING: {
    label: "In review",
    title: "We’re reading your application",
    text: "We’ll tell you as soon as we’ve decided. You can keep shopping in the meantime."
  },
  APPROVED: { label: "Approved", title: "Your stall is open", text: "Add your first products, and we’ll check them before shoppers see them." },
  REJECTED: { label: "Not accepted", title: "We couldn’t accept your application", text: "Here’s why, so you know what to change." },
  SUSPENDED: { label: "Suspended", title: "Your stall is suspended", text: "Shoppers can’t see your products right now." }
};

export function SellerApplicationStatus() {
  const { accessToken, refreshCurrentSession, user } = useAuth();
  const [application, setApplication] = useState<SellerApplication | null>(null);
  const [didRefreshSellerSession, setDidRefreshSellerSession] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!accessToken) {
      return;
    }

    getMySellerApplication(accessToken)
      .then(setApplication)
      .catch((caughtError) => {
        setError(
          messageFrom(caughtError, "We couldn’t load your application. Please try again.")
        );
      })
      .finally(() => setIsLoading(false));
  }, [accessToken]);

  useEffect(() => {
    if (
      application?.status !== "APPROVED" ||
      user?.role === "SELLER" ||
      didRefreshSellerSession
    ) {
      return;
    }

    setDidRefreshSellerSession(true);
    refreshCurrentSession().catch(() => undefined);
  }, [
    application?.status,
    didRefreshSellerSession,
    refreshCurrentSession,
    user?.role,
  ]);

  if (isLoading) {
    return (
      <>
        <PageHead title="Your application" />
        <Loading>Loading your application...</Loading>
      </>
    );
  }

  if (error) {
    return (
      <>
        <PageHead title="Your application" />
        <Notice className="mt-6">{error}</Notice>
      </>
    );
  }

  if (!application) {
    return (
      <>
        <PageHead title="Your application" />
        <div className="mt-6">
          <Empty
            action={
              <Link className="btn" href="/dashboard/seller/apply">
                Apply to sell
              </Link>
            }
            title="You haven’t applied yet"
          >
            Tell us what you make or sell. It takes a few minutes.
          </Empty>
        </div>
      </>
    );
  }

  const { label, text, title } = outcomes[application.status];

  return (
    <>
      <PageHead title={title}>
        <p>{text}</p>
      </PageHead>
      {application.rejectionReason ? <Notice className="mt-6 max-w-2xl">{application.rejectionReason}</Notice> : null}

      <section className="mt-8 max-w-2xl border border-t-0 border-line">
        <Awning color={application.status === "APPROVED" ? "GREEN" : "INK"} />
        <div className="px-4 pb-6 pt-3 sm:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 className="min-w-0 break-words text-2xl">{application.storeName}</h2>
            <StatusText label={label} status={application.status} />
          </div>
          <p className="mt-2 break-words text-muted">{application.storeDescription}</p>
          <dl className="mt-5 grid gap-3">
            {[
              ["Sent", formatDate(application.createdAt)],
              ["Phone", application.phone],
              ["Address", application.address]
            ].map(([name, value]) => (
              <div className="grid grid-cols-[90px_minmax(0,1fr)] gap-4" key={name}>
                <dt className="text-muted">{name}</dt>
                <dd className="whitespace-pre-line break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {application.status === "APPROVED" ? (
        <Link className="btn mt-7" href="/dashboard/seller">
          Go to your stall
        </Link>
      ) : application.status === "REJECTED" ? (
        <Link className="btn btn-outline mt-7" href="/dashboard/seller/apply">
          Apply again
        </Link>
      ) : null}
    </>
  );
}
