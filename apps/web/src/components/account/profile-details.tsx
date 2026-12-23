"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Notice, PageHead } from "@/components/ui/states";
import { apiRequest } from "@/lib/api";
import type { AuthUser } from "@/lib/auth";
import { messageFrom } from "@/lib/format";

const accountTypes: Record<AuthUser["role"], string> = {
  ADMIN: "Marketplace admin",
  BUYER: "Buyer",
  PENDING_SELLER: "Buyer, with a stall application in review",
  SELLER: "Buyer and stall owner",
  SUPPORT: "Marketplace support"
};

export function ProfileDetails() {
  const { accessToken, user } = useAuth();
  const [profile, setProfile] = useState<AuthUser | null>(user);
  const [error, setError] = useState("");

  const loadProfile = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      setProfile(await apiRequest<AuthUser>("/users/profile", { token: accessToken }));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your latest details. Please try again."));
    }
  }, [accessToken]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  return (
    <>
      <PageHead title="Your details" />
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
