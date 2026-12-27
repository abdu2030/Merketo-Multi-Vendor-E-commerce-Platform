"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { CollectionView } from "@/components/home/collection";
import { HomeView } from "@/components/home/home-view";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Loading, Notice } from "@/components/ui/states";
import { getCollectionPreview, getHomePreview, publishHome } from "@/lib/admin-home";
import { messageFrom } from "@/lib/format";
import { Collection, Home, HomeShelves, getHomeShelves } from "@/lib/home-page";

const PREVIEW = "/dashboard/admin/home/preview";

type Shown = { home: Home; shelves: HomeShelves; collection: Collection | null; revision: number; hasDraft: boolean };

/** The shop as it will look, before shoppers can see it. */
export function HomePreview({ slug }: { slug?: string }) {
  const token = useAuth().accessToken ?? "";
  const [shown, setShown] = useState<Shown | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isPublished, setIsPublished] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");

    try {
      const [preview, shelves, collection] = await Promise.all([
        getHomePreview(token),
        getHomeShelves(),
        slug ? getCollectionPreview(token, slug) : null
      ]);
      setShown({ ...preview, shelves, collection });
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the preview. Please try again."));
    }
  }, [slug, token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function publish() {
    if (!shown) {
      return;
    }

    setIsPublishing(true);
    setError("");

    try {
      const { hasDraft, revision } = await publishHome(token, shown.revision);
      setShown({ ...shown, hasDraft, revision });
      setIsPublished(true);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t publish the home page. Please try again."));
    } finally {
      setIsPublishing(false);
    }
  }

  return (
    <>
      <ShopFrame>
        {shown ? (
          shown.collection ? (
            <CollectionView collection={shown.collection} />
          ) : (
            <HomeView collectionsPath={PREVIEW} home={shown.home} shelves={shown.shelves} />
          )
        ) : error ? null : (
          <div className="page">
            <Loading>Loading the preview...</Loading>
          </div>
        )}
      </ShopFrame>
      <aside aria-label="Preview" className="bottom-bar sticky bottom-0 z-10 border-t border-line bg-paper shadow-menu">
        <div className="page py-3.5">
          {error ? (
            <Notice className="mb-3.5">
              {error}{" "}
              <button className="link" onClick={() => void load()} type="button">
                Load it again
              </button>
            </Notice>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
            <p role="status">
              <strong className="font-semibold">{isPublished ? "Published." : "Preview."}</strong>{" "}
              {isPublished || (shown && !shown.hasDraft) ? "This is what shoppers see now." : "Shoppers can’t see this yet."}
            </p>
            <div className="flex flex-wrap items-center gap-6">
              {slug ? (
                <Link className="link" href={PREVIEW}>
                  Back to the home page
                </Link>
              ) : null}
              <Link className="link" href="/dashboard/admin/home">
                {isPublished ? "Back to the editor" : "Keep editing"}
              </Link>
              {isPublished ? (
                <Link className="btn btn-small" href="/">
                  View the shop
                </Link>
              ) : shown?.hasDraft ? (
                <button className="btn btn-small" disabled={isPublishing} onClick={() => void publish()} type="button">
                  {isPublishing ? "Publishing..." : "Publish"}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
