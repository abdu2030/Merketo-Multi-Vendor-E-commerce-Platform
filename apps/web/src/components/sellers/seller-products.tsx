"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import { Price } from "@/components/products/price";
import { useSeller } from "@/components/sellers/seller-shell";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { messageFrom } from "@/lib/format";
import { archiveSellerProduct, getSellerProducts, SellerProduct } from "@/lib/seller-products";

const PRODUCTS = "/dashboard/seller/products";

/** Everything in the stall, with drafts and things that aren't on sale any more. */
export function SellerProducts() {
  const { accessToken } = useAuth();
  const { isOpen, refresh } = useSeller();
  const { data: products, error: loadError, isLoading, reload } = useOwnData(getSellerProducts, "We couldn’t load your products. Please try again.");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const addButton = (
    <Link className="btn btn-small" href={`${PRODUCTS}/new`}>
      Add a product
    </Link>
  );

  async function archive(product: SellerProduct) {
    setError("");
    setSuccess("");

    try {
      await archiveSellerProduct(product.id, accessToken ?? "");
      setSuccess(isOpen ? "Archived. Shoppers can’t see it any more." : "Archived.");
      await Promise.all([reload(), refresh()]);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t archive the product. Please try again."));
    }
  }

  return (
    <>
      <PageHead
        actions={
          <>
            {products?.length ? (
              <Link className="btn btn-outline btn-small" href={`${PRODUCTS}/stock`}>
                Change stock
              </Link>
            ) : null}
            {addButton}
          </>
        }
        title="Products"
      />
      {error || loadError ? (
        <Notice className="mt-6">
          {error || loadError}{" "}
          {loadError ? (
            <button className="link" onClick={() => void reload()} type="button">
              Try again
            </button>
          ) : null}
        </Notice>
      ) : null}
      {success ? (
        <Notice className="mt-6" tone="good">
          {success}
        </Notice>
      ) : null}

      {products?.length ? (
        <ul className="mt-6 border-b border-line">
          {products.map((product) => (
            <ProductRow key={product.id} onArchive={() => void archive(product)} product={product} />
          ))}
        </ul>
      ) : products ? (
        <div className="mt-6">
          <Empty
            action={
              <Link className="btn" href={`${PRODUCTS}/new`}>
                Add a product
              </Link>
            }
            title="Add your first product"
          >
            You need a photo, a price and a few words about it. We check it before shoppers see it.
          </Empty>
        </div>
      ) : isLoading ? (
        <Loading>Loading your products...</Loading>
      ) : null}
    </>
  );
}

function ProductRow({ onArchive, product }: { onArchive: () => void; product: SellerProduct }) {
  const { isOpen } = useSeller();
  const { category, currency, id, images, priceCents, sale, status, stockQuantity, title } = product;

  return (
    <li className="grid grid-cols-[60px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-t border-line py-3.5 md:grid-cols-[60px_minmax(0,1fr)_130px_100px_90px_130px]">
      <Photo alt="" className="row-span-2 h-[60px] w-[60px] self-start md:row-span-1" src={images[0]?.url} />
      <div className="min-w-0">
        <h2 className="truncate font-sans text-base font-medium tracking-normal">{title}</h2>
        <p className="truncate text-sm text-muted">{category.name}</p>
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-x-5 gap-y-1 md:contents">
        <StatusText label={status === "APPROVED" && isOpen ? "In the shop" : undefined} status={status} />
        <span className={stockQuantity ? "" : status === "DRAFT" ? "text-muted" : "font-semibold text-tomato"}>
          {stockQuantity ? `${stockQuantity} left` : status === "DRAFT" ? "None yet" : "Sold out"}
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2">
          {priceCents ? (
            <Price currency={currency} oldPriceCents={sale?.isOn ? priceCents : null} priceCents={sale?.isOn ? sale.priceCents : priceCents} />
          ) : (
            <span className="font-semibold">No price</span>
          )}
        </span>
        <span className="flex gap-4 md:justify-end">
          <Link aria-label={`Edit ${title}`} className="link py-2 text-sm" href={`${PRODUCTS}/${id}`}>
            Edit
          </Link>
          {status !== "ARCHIVED" ? (
            <button aria-label={`Archive ${title}`} className="link py-2 text-sm" onClick={onArchive} type="button">
              Archive
            </button>
          ) : null}
        </span>
      </div>
    </li>
  );
}
