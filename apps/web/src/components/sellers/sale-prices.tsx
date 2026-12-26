"use client";

import { useEffect, useRef, useState } from "react";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import { Price } from "@/components/products/price";
import { SalePriceDialog } from "@/components/sellers/sale-price-dialog";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { formatDay, formatDays, formatMoney } from "@/lib/format";
import { describeSaving, endSale, getSalePrices, type OwnSale, type SaleProduct, type SaleTerms, setSalePrice } from "@/lib/sale-prices";

type OnSale = SaleProduct & { sale: OwnSale };

/** `startWith` is the product that the seller came here for. */
export function SalePrices({ startWith }: { startWith?: string }) {
  const { accessToken } = useAuth();
  const { change, data: products, error, reload } = useOwnData(getSalePrices, "We couldn’t load your sale prices. Please try again.");
  /** The product in the form, or "new" to choose one. */
  const [editing, setEditing] = useState<string | null>(startWith ?? null);
  const [ending, setEnding] = useState<OnSale | null>(null);
  const [done, setDone] = useState("");
  const heading = useRef<HTMLDivElement>(null);
  const reduced = (products ?? []).filter((product): product is OnSale => product.sale !== null).sort((a, b) => a.sale.startsOn.localeCompare(b.sale.startsOn));
  const others = (products ?? []).filter(({ sale }) => !sale);
  const chosen = products?.find(({ id }) => id === editing);

  // The button that was pressed goes away with its row, so the keyboard goes on from here.
  useEffect(() => {
    if (done && document.activeElement === document.body) {
      heading.current?.focus();
    }
  }, [done, ending, products]);

  async function save({ id, title }: SaleProduct, terms: SaleTerms) {
    if (accessToken) {
      change(await setSalePrice(accessToken, id, terms));
      setEditing(null);
      setDone(`The sale price of ${title} is saved.`);
    }
  }

  async function end({ id, sale, title }: OnSale) {
    if (accessToken) {
      change(await endSale(accessToken, id));
      setEnding(null);
      setDone(sale.isOn ? `The sale of ${title} has ended.` : `The sale of ${title} is cancelled.`);
    }
  }

  const open = (id: string) => {
    setDone("");
    setEditing(id);
  };

  return (
    <>
      <div className="outline-none" ref={heading} tabIndex={-1}>
        <PageHead
          actions={
            others.length ? (
              <button className="btn btn-small" onClick={() => open("new")} type="button">
                Set a sale price
              </button>
            ) : null
          }
          title="Sale prices"
        >
          Lower a price for a while. A sale starts and ends by itself, and shoppers see your old price next to the new one.
        </PageHead>
      </div>
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {done ? (
        <Notice className="mt-6" tone="good">
          {done}
        </Notice>
      ) : null}

      {reduced.length ? (
        <ul className="mt-8 border-b border-line">
          {reduced.map((product) => (
            <SaleRow
              key={product.id}
              onEdit={() => open(product.id)}
              onEnd={() => {
                setDone("");
                setEnding(product);
              }}
              product={product}
            />
          ))}
        </ul>
      ) : products?.length ? (
        <div className="mt-8">
          <Empty title="No sale prices now">Choose a product, a lower price and the days. We do the rest.</Empty>
        </div>
      ) : products ? (
        <div className="mt-8">
          <Empty
            action={
              <Link className="btn" href="/dashboard/seller/products">
                Go to your products
              </Link>
            }
            title="Nothing in the shop yet"
          >
            Once something of yours is in the shop, you can give it a sale price here.
          </Empty>
        </div>
      ) : error ? null : (
        <Loading>Loading your sale prices...</Loading>
      )}

      {products && editing && (chosen || others.length) ? (
        <SalePriceDialog choices={others} key={editing} onClose={() => setEditing(null)} onSave={save} start={chosen} />
      ) : null}
      {ending ? (
        <DecisionDialog
          action={ending.sale.isOn ? "End the sale" : "Cancel the sale"}
          needsReason={false}
          onClose={() => setEnding(null)}
          onDecide={() => end(ending)}
          text={
            ending.sale.isOn
              ? `Shoppers pay ${formatMoney(ending.priceCents, ending.currency)} again from now on. Its next sale can start 30 days after this one.`
              : `It hasn’t started yet, so the price just stays ${formatMoney(ending.priceCents, ending.currency)}.`
          }
          title={ending.sale.isOn ? `End the sale of ${ending.title}?` : `Cancel the sale of ${ending.title}?`}
        />
      ) : null}
    </>
  );
}

function SaleRow({ onEdit, onEnd, product }: { onEdit: () => void; onEnd: () => void; product: OnSale }) {
  const { currency, highestCents, imageUrl, isInShop, priceCents, sale, title } = product;
  const prices = { oldPriceCents: priceCents, priceCents: sale.priceCents };
  const hasSeveralPrices = highestCents > priceCents;

  return (
    <li className="grid grid-cols-[60px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-t border-line py-3.5 md:grid-cols-[60px_minmax(0,1fr)_220px_110px]">
      <Photo alt="" className="row-span-3 h-[60px] w-[60px] self-start md:row-span-1" src={imageUrl} />
      <div className="min-w-0">
        <h2 className="truncate font-sans text-base font-medium tracking-normal">{title}</h2>
        <p className="flex flex-wrap items-baseline gap-x-2.5">
          <Price currency={currency} isFrom={hasSeveralPrices} {...prices} />
          <span className="text-sm text-muted">{describeSaving(prices, hasSeveralPrices)}</span>
        </p>
      </div>
      <div className="col-start-2 md:col-start-auto">
        <p className="inline-flex items-center gap-2 font-semibold">
          <span aria-hidden="true" className={`h-2 w-2 flex-none rounded-full ${sale.isOn ? "bg-green" : "bg-marigold"}`} />
          {sale.isOn ? `Until ${formatDay(sale.endsOn)}` : formatDays(sale.startsOn, sale.endsOn)}
        </p>
        {isInShop ? null : <p className="text-sm text-tomato">Shoppers can’t see it now</p>}
      </div>
      <div className="col-start-2 flex gap-5 md:col-start-auto md:justify-end">
        {isInShop ? (
          <button aria-label={`Edit the sale of ${title}`} className="link py-1.5 text-sm" onClick={onEdit} type="button">
            Edit
          </button>
        ) : null}
        <button aria-label={`${sale.isOn ? "End" : "Cancel"} the sale of ${title}`} className="link py-1.5 text-sm" onClick={onEnd} type="button">
          {sale.isOn ? "End" : "Cancel"}
        </button>
      </div>
    </li>
  );
}
