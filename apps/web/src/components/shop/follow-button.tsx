"use client";

import Link from "@/components/ui/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Notice } from "@/components/ui/states";
import { getFollow, setFollow } from "@/lib/follows";
import { messageFrom } from "@/lib/format";

export function FollowButton({ stallId }: { stallId: string }) {
  const { accessToken, isLoading, isSessionUnknown, retrySession } = useAuth();
  /** Null until we know. */
  const [isFollowing, setIsFollowing] = useState<boolean | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!accessToken) {
      setIsFollowing(null);
      return;
    }

    let isCurrent = true;

    getFollow(accessToken, stallId)
      .then((follow) => isCurrent && setIsFollowing(follow.isFollowing))
      // Following again does no harm, so offer it when we can't find out.
      .catch(() => isCurrent && setIsFollowing(false));

    return () => {
      isCurrent = false;
    };
  }, [accessToken, stallId]);

  async function save(next: boolean) {
    if (!accessToken || isSaving) {
      return;
    }

    setIsSaving(true);
    setError("");

    try {
      setIsFollowing((await setFollow(accessToken, stallId, next)).isFollowing);
    } catch (caught) {
      setError(messageFrom(caught, next ? "We couldn’t follow this stall. Please try again." : "We couldn’t stop following. Please try again."));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mt-6">
      {isSessionUnknown ? (
        <>
          <Notice className="mb-3 max-w-xl">We couldn’t check whether you’re signed in. Wait a minute, then try again.</Notice>
          <button className="btn btn-outline" onClick={retrySession} type="button">
            Try again
          </button>
        </>
      ) : !isLoading && !accessToken ? (
        <Link className="btn" href="/login">
          Sign in to follow
        </Link>
      ) : (
        // One button for both, so the keyboard stays on it.
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button className={`btn ${isFollowing ? "btn-outline" : ""}`} disabled={isFollowing === null} onClick={() => void save(!isFollowing)} type="button">
            {isFollowing ? "Stop following" : "Follow stall"}
          </button>
          <p role="status">
            {isFollowing ? (
              <>
                You follow this stall.{" "}
                <Link className="link" href="/dashboard/following">
                  See all you follow
                </Link>
              </>
            ) : null}
          </p>
        </div>
      )}
      {error ? <Notice className="mt-3 max-w-xl">{error}</Notice> : null}
    </div>
  );
}
