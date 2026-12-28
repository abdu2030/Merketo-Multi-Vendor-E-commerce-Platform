"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { AddressBook } from "@/components/account/address-book";
import { CloseAccount } from "@/components/account/close-account";
import { DetailsDialog } from "@/components/account/details-dialog";
import { DetailInput } from "@/components/checkout/detail-fields";
import { problemsWith } from "@/components/checkout/details";
import { Notice, PageHead } from "@/components/ui/states";
import { useOnReturn } from "@/components/ui/use-on-return";
import { type AuthUser, getProfile, updateProfile } from "@/lib/auth";
import { messageFrom } from "@/lib/format";

const accountTypes: Record<AuthUser["role"], string> = {
  ADMIN: "Marketplace admin",
  BUYER: "Buyer",
  PENDING_SELLER: "Buyer, with a stall application in review",
  SELLER: "Buyer and stall owner",
  SUPPORT: "Marketplace support"
};

export function ProfileDetails() {
  const { accessToken, keepUser, user } = useAuth();
  const [profile, setProfile] = useState<AuthUser | null>(user);
  const [error, setError] = useState("");
  const [isChanging, setIsChanging] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      setProfile(await getProfile(accessToken));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your latest details. Please try again."));
    }
  }, [accessToken]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);
  useOnReturn(loadProfile);

  return (
    <>
      <PageHead
        actions={
          profile && accessToken ? (
            <button className="btn btn-outline" onClick={() => setIsChanging(true)} type="button">
              Change your name or phone
            </button>
          ) : null
        }
        title="Your details"
      />
      {isSaved ? (
        <Notice className="mt-6" tone="good">
          Your details are saved.
        </Notice>
      ) : null}
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void loadProfile()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {profile ? (
        <dl className="mt-6 border-b border-line lg:mt-8">
          <Detail label="Name" value={profile.fullName} />
          <Detail label="Email" value={profile.email} />
          <Detail label="Phone" value={profile.phone || "Not added"} />
          <Detail label="Account" value={accountTypes[profile.role]} />
          <Detail
            label="Password"
            value={
              <Link className="link" href="/password-reset">
                Change your password
              </Link>
            }
          />
        </dl>
      ) : null}
      {accessToken ? <AddressBook token={accessToken} /> : null}
      {accessToken && profile ? <CloseAccount role={profile.role} token={accessToken} /> : null}
      {isChanging && profile && accessToken ? (
        <DetailsDialog
          findProblems={(details) => problemsWith(details, ["fullName", "phone"])}
          onClose={() => setIsChanging(false)}
          onSave={async ({ fullName, phone }) => {
            setIsSaved(false);
            const saved = await updateProfile(accessToken, { fullName, phone });
            setProfile(saved);
            keepUser(saved);
            setIsSaved(true);
            setIsChanging(false);
          }}
          start={{ fullName: profile.fullName, phone: profile.phone ?? "" }}
          title="Your name and phone"
        >
          {(form) => (
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <DetailInput autoComplete="name" form={form} label="Full name" name="fullName" required />
              <DetailInput autoComplete="tel" form={form} label="Phone (optional)" name="phone" type="tel" />
            </div>
          )}
        </DetailsDialog>
      ) : null}
    </>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-t border-line py-4 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-6">
      <dt className="text-muted">{label}</dt>
      <dd className="break-words font-medium">{value}</dd>
    </div>
  );
}
