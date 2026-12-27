"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { StockAlert } from "@/components/products/stock-alert";
import { useSaved } from "@/components/saved/saved-provider";
import { ProductCard } from "@/components/shop/product-card";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { useFirstNew } from "@/components/ui/use-first-new";
import { messageFrom, plural } from "@/lib/format";
import { getProductsByIds, type PublicProduct } from "@/lib/public-products";

const PIECES_AT_A_TIME = 24;

export function SavedProducts() {
  const { accessToken, isSessionUnknown, retrySession } = useAuth();
  const { hasFailed, ids, isReady, retry } = useSaved();
  const isOnDeviceOnly = isReady && !accessToken && !isSessionUnknown && ids.length > 0;

  return (
    <div className="page pt-8 lg:pt-12">
      <PageHead title="Saved">
        {isOnDeviceOnly ? (
          <>
            This list is only on this device.{" "}
            <Link className="link text-ink" href="/login">
              Sign in
            </Link>{" "}
            to keep it in your account.
          </>
        ) : null}
      </PageHead>
      <div className="mt-8 lg:mt-10">
        {!isReady ? (
          <Loading>Loading your list...</Loading>
        ) : (
          <>
            {isSessionUnknown || hasFailed ? (
              <Notice className="mb-8">
                {isSessionUnknown
                  ? "We couldn’t check whether you’re signed in, so this only shows what you saved on this device."
                  : "We couldn’t load the list in your account."}{" "}
                <button className="link" onClick={isSessionUnknown ? retrySession : retry} type="button">
                  Try again
                </button>
              </Notice>
            ) : null}
            {ids.length || !hasFailed ? <SavedList ids={ids} key={String(hasFailed)} /> : null}
          </>
        )}
      </div>
    </div>
  );
}

function SavedList({ ids }: { ids: string[] }) {
  // The list as it was when the page opened. What someone takes off stays in sight, so they can put it back.
  const [listed] = useState(ids);
  const [pages, setPages] = useState<PublicProduct[][]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const seen = Math.min(listed.length, pages.length * PIECES_AT_A_TIME);
  const products = pages.flat();
  const gone = seen - products.length;
  const { expectMore, list } = useFirstNew<HTMLUListElement>(products.length);

  const loadPage = useCallback(
    async (page: number) => {
      const wanted = listed.slice(page * PIECES_AT_A_TIME, (page + 1) * PIECES_AT_A_TIME);

      if (!wanted.length) {
        return;
      }

      setIsLoading(true);
      setError("");

      try {
        const found = await getProductsByIds(wanted);

        setPages((current) => [...current.slice(0, page), found]);
      } catch (caught) {
        setError(messageFrom(caught, "We couldn’t load what you saved. Please try again."));
      } finally {
        setIsLoading(false);
      }
    },
    [listed]
  );

  useEffect(() => {
    void loadPage(0);
  }, [loadPage]);

  if (!listed.length) {
    return (
      <Empty action={<Link className="btn" href="/products?sort=newest">See what’s new</Link>} title="Nothing saved yet">
        Press the heart on anything you like, and you’ll find it here.
      </Empty>
    );
  }

  return (
    <>
      {products.length ? (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4 lg:gap-y-10" ref={list}>
          {products.map((product) => (
            <li key={product.id}>
              <ProductCard heading="h2" product={product} />
              {product.stockQuantity > 0 || product.store.pause ? null : <StockAlert name={product.title} productId={product.id} />}
            </li>
          ))}
        </ul>
      ) : null}
      {isLoading ? <Loading>Loading what you saved...</Loading> : null}
      {error ? (
        <Notice className="mt-8">
          {error}{" "}
          <button className="link" onClick={() => void loadPage(pages.length)} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {seen < listed.length && pages.length && !isLoading && !error ? (
        <button
          className="btn btn-outline mt-10"
          onClick={() => {
            expectMore();
            void loadPage(pages.length);
          }}
          type="button"
        >
          Show more
        </button>
      ) : null}
      {gone ? (
        <p className="mt-10 text-muted">
          {plural(gone, "thing")} you saved {gone === 1 ? "isn’t" : "aren’t"} on sale right now.
        </p>
      ) : null}
    </>
  );
}
