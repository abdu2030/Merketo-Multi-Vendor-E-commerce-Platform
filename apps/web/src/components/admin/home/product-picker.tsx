"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Photo } from "@/components/ui/photo";
import { Loading, Notice } from "@/components/ui/states";
import type { ChosenProduct } from "@/lib/admin-home";
import { formatMoney, messageFrom, plural } from "@/lib/format";
import { PublicProduct, getPublicProducts } from "@/lib/public-products";

const TYPING_PAUSE_MS = 250;

/** Finds products by name and adds them, or takes them off again. */
export function ProductPicker({
  chosenIds,
  most,
  onAdd,
  onClose,
  onRemove,
  title
}: {
  chosenIds: string[];
  most: number;
  onAdd: (product: ChosenProduct) => void;
  onClose: () => void;
  onRemove: (id: string) => void;
  title: string;
}) {
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<PublicProduct[] | null>(null);
  const [error, setError] = useState("");
  const isFull = chosenIds.length >= most;

  useEffect(() => {
    let stopped = false;
    const pause = setTimeout(() => {
      const q = search.trim();

      getPublicProducts({ q: q || undefined, sort: q ? "relevance" : "newest", limit: 12 })
        .then(({ items }) => {
          if (!stopped) {
            setProducts(items);
            setError("");
          }
        })
        .catch((caught) => {
          if (!stopped) {
            setError(messageFrom(caught, "We couldn’t load the products. Please try again."));
          }
        });
    }, search ? TYPING_PAUSE_MS : 0);

    return () => {
      stopped = true;
      clearTimeout(pause);
    };
  }, [search]);

  return (
    <Dialog onClose={onClose} title={title}>
      <Field className="mt-5" label="Find a product">
        <input className="field" onChange={(event) => setSearch(event.target.value)} type="search" value={search} />
      </Field>
      <p className="mt-3 text-sm text-muted" role="status">
        {isFull ? `That’s the most you can add. Remove one to add another.` : `${plural(chosenIds.length, "product")} added, ${most} at most.`}
      </p>
      {error ? <Notice className="mt-4">{error}</Notice> : null}
      {products ? (
        products.length ? (
          <ul className="mt-4 border-b border-line">
            {products.map((product) => {
              const isChosen = chosenIds.includes(product.id);

              return (
                <li className="flex items-center gap-4 border-t border-line py-2.5" key={product.id}>
                  <Photo alt="" className="h-14 w-14 flex-none" src={product.image?.url} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{product.title}</p>
                    <p className="truncate text-sm text-muted">
                      {product.store.name}, {formatMoney(product.priceCents, product.currency)}
                    </p>
                  </div>
                  <button
                    aria-label={`${isChosen ? "Remove" : "Add"} ${product.title}`}
                    className={`btn btn-small ${isChosen ? "btn-outline" : ""}`}
                    disabled={!isChosen && isFull}
                    onClick={() =>
                      isChosen
                        ? onRemove(product.id)
                        : onAdd({ id: product.id, title: product.title, imageUrl: product.image?.url ?? null, isOnSale: true })
                    }
                    type="button"
                  >
                    {isChosen ? "Remove" : "Add"}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-10 text-muted">Nothing on sale matches that. Try another word.</p>
        )
      ) : error ? null : (
        <Loading>Loading products...</Loading>
      )}
      <button className="btn mt-6" onClick={onClose} type="button">
        Done
      </button>
    </Dialog>
  );
}
