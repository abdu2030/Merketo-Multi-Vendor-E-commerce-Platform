"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { Details } from "@/components/admin/details";
import { useAuth } from "@/components/auth/auth-provider";
import { Dialog } from "@/components/ui/dialog";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { AdminProduct, decideAdminProduct, getAdminProduct, getPendingAdminProducts, ProductDecision } from "@/lib/admin-products";
import { formatDate, formatMoney, messageFrom, plural } from "@/lib/format";
import { listValues } from "@/lib/options";

/** With `openId`, that product is open at once. */
export function ProductReview({ openId }: { openId?: string }) {
  const { accessToken } = useAuth();
  const { refresh } = useAdmin();
  const [products, setProducts] = useState<AdminProduct[] | null>(null);
  const [opened, setOpened] = useState<AdminProduct | null>(null);
  const [deciding, setDeciding] = useState<{ decision: ProductDecision; product: AdminProduct } | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [isGone, setIsGone] = useState(false);

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      setProducts(await getPendingAdminProducts(accessToken));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the products. Please try again."));
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = useCallback(
    async (id: string) => {
      if (!accessToken) {
        return;
      }

      setError("");
      setIsGone(false);

      try {
        const product = await getAdminProduct(id, accessToken);
        const isWaiting = product.status === "PENDING_REVIEW";
        setOpened(isWaiting ? product : null);
        setIsGone(!isWaiting);
      } catch (caught) {
        setError(messageFrom(caught, "We couldn’t open that product. Please try again."));
      }
    },
    [accessToken]
  );

  useEffect(() => {
    if (openId) {
      void open(openId);
    }
  }, [open, openId]);

  function startDecision(product: AdminProduct, decision: ProductDecision) {
    setOpened(null);
    setIsGone(false);
    setDone("");
    setDeciding({ decision, product });
  }

  async function decide(reason?: string) {
    if (!accessToken || !deciding) {
      return;
    }

    const { decision, product } = deciding;
    await decideAdminProduct(product, decision, accessToken, reason).catch((caught: unknown) => {
      // The stall may have changed it, so get what it looks like now.
      void load();
      throw caught;
    });
    setProducts((current) => current?.filter(({ id }) => id !== product.id) ?? null);

    // The stall may have opened with it, and then its other products go straight into the shop.
    if (!product.store.openedAt) {
      void load();
    }

    setDeciding(null);
    setDone(decision === "approve" ? `${product.title} is ${product.store.openedAt ? "in the shop" : "approved"}.` : `${product.title} wasn’t accepted.`);
    void refresh();
  }

  return (
    <>
      <PageHead title={products?.length ? `${plural(products.length, "product")} to review` : "Products to review"} />
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          {products ? null : (
            <button className="link" onClick={() => void load()} type="button">
              Try again
            </button>
          )}
        </Notice>
      ) : null}
      {isGone ? (
        <Notice className="mt-6" tone="note">
          Someone has already decided about that product, or the stall took it back.
        </Notice>
      ) : null}
      {done ? (
        <Notice className="mt-6" tone="good">
          {done}
        </Notice>
      ) : null}

      {products?.length ? (
        <ul className="mt-6 border-b border-line">
          {products.map((product) => (
            <li className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-x-5 gap-y-3 border-t border-line py-4 lg:grid-cols-[72px_minmax(0,1fr)_110px_auto]" key={product.id}>
              <Photo alt="" className="h-[72px] w-[72px]" src={product.images[0]?.url} />
              <div className="min-w-0">
                <h2 className="break-words font-sans text-base font-medium tracking-normal">{product.title}</h2>
                <p className="truncate text-sm text-muted">
                  {product.store.name}, {product.category.name}
                </p>
                <p className="text-sm text-muted">Sent {formatDate(product.updatedAt)}</p>
              </div>
              <div className="col-start-2 lg:col-start-auto">
                <p className="font-semibold">{formatMoney(product.priceCents, product.currency)}</p>
                <p className="text-sm text-muted">{product.stockQuantity ? `${product.stockQuantity} in stock` : "None in stock"}</p>
              </div>
              <div className="col-start-2 flex flex-wrap items-center gap-x-5 gap-y-2 lg:col-start-auto">
                <button aria-label={`Look at ${product.title}`} className="btn btn-outline btn-small" onClick={() => void open(product.id)} type="button">
                  Look
                </button>
                <button aria-label={`Approve ${product.title}`} className="btn btn-small" onClick={() => startDecision(product, "approve")} type="button">
                  Approve
                </button>
                <button aria-label={`Turn down ${product.title}`} className="link py-2 text-sm" onClick={() => startDecision(product, "reject")} type="button">
                  Turn down
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : products ? (
        <div className="mt-6">
          <Empty title="Every product has been checked">New ones show up here as soon as a stall sends them.</Empty>
        </div>
      ) : error ? null : (
        <Loading>Loading products...</Loading>
      )}

      {opened ? (
        <Dialog onClose={() => setOpened(null)} title={opened.title}>
          {opened.images.length ? (
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {opened.images.map((image) => (
                <Photo alt={image.altText ?? opened.title} className="aspect-square w-full" key={image.id} src={image.url} />
              ))}
            </div>
          ) : (
            <Notice className="mt-5">This product has no photos.</Notice>
          )}
          <p className="my-5 whitespace-pre-line break-words">{opened.description}</p>
          <Details
            rows={[
              [opened.variants?.some(({ priceDeltaCents }) => priceDeltaCents) ? "Price from" : "Price", formatMoney(opened.priceCents, opened.currency)],
              ["Stock", opened.stockQuantity],
              ["Category", opened.category.name],
              ["Stall", opened.store.name],
              ["Owner", `${opened.store.sellerProfile.user.fullName}\n${opened.store.sellerProfile.user.email}`],
              ...(opened.tags.length ? [["Search words", opened.tags.join(", ")] as [string, string]] : []),
              ...(opened.optionNames ?? []).map((name, index) => [name, listValues(opened.variants ?? [], index).join(", ")] as [string, string])
            ]}
          />
          <div className="mt-6 flex flex-wrap items-center gap-6">
            <button className="btn" onClick={() => startDecision(opened, "approve")} type="button">
              Approve
            </button>
            <button className="link" onClick={() => startDecision(opened, "reject")} type="button">
              Turn down
            </button>
          </div>
        </Dialog>
      ) : null}

      {deciding ? (
        <DecisionDialog
          action={deciding.decision === "approve" ? "Approve" : "Turn down"}
          needsReason={deciding.decision === "reject"}
          onClose={() => setDeciding(null)}
          onDecide={decide}
          text={
            deciding.decision === "approve"
              ? deciding.product.store.openedAt
                ? "Shoppers will see it in the shop straight away."
                : "This stall isn’t open yet. Shoppers see it as soon as the stall has everything it needs."
              : "It stays hidden from shoppers. The stall can read your reason, so say what they should change."
          }
          title={deciding.decision === "approve" ? `Approve ${deciding.product.title}?` : `Turn down ${deciding.product.title}?`}
        />
      ) : null}
    </>
  );
}
