"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { StallGrid } from "@/components/shop/stall-card";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { getFollowedStalls } from "@/lib/follows";
import { messageFrom } from "@/lib/format";
import type { HomeStall } from "@/lib/home-page";

export function FollowedStalls() {
  const { accessToken } = useAuth();
  const [stalls, setStalls] = useState<HomeStall[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      setStalls(await getFollowedStalls(accessToken));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your stalls. Please try again."));
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <PageHead title="Stalls you follow">{stalls?.length ? "Each one with the newest things it sells." : null}</PageHead>
      <div className="mt-8 lg:mt-10">
        {error ? (
          <Notice>
            {error}{" "}
            <button className="link" onClick={() => void load()} type="button">
              Try again
            </button>
          </Notice>
        ) : !stalls ? (
          <Loading>Loading your stalls...</Loading>
        ) : stalls.length ? (
          <StallGrid heading="h2" stalls={stalls} />
        ) : (
          <Empty action={<Link className="btn" href="/stalls">See all stalls</Link>} title="You don’t follow any stalls yet">
            Follow a stall from its page, and you’ll find it here with its newest pieces.
          </Empty>
        )}
      </div>
    </>
  );
}
