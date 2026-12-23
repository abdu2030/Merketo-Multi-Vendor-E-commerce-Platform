import { Awning, stallColor } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { SummaryRow } from "@/components/ui/states";
import { groupByStore } from "@/lib/by-store";
import type { CartSummary } from "@/lib/cart";
import { formatMoney, plural } from "@/lib/format";

export function OrderSummary({ cart, total }: { cart: CartSummary; total: string }) {
  const stalls = groupByStore(cart.items, (item) => item.product.store);

  return (
    <aside className="bg-linen px-4 py-8 sm:px-6 lg:px-12 lg:py-10">
      <h2 className="text-2xl">Your order</h2>
      {stalls.map(({ items, store }) => (
        <section aria-label={store.name} className="mt-4 bg-paper pb-4 first-of-type:mt-5" key={store.id}>
          <Awning color={stallColor(store.slug)} />
          <div className="px-5 pt-2">
            <h3 className="font-sans text-base font-semibold tracking-normal">{store.name}</h3>
            {items.map(({ id, optionLabel, pricing, product, quantity }) => (
              <div className="mt-3.5 flex items-center gap-4" key={id}>
                <Photo alt="" className="h-[72px] w-[72px] flex-none" src={product.image?.url} />
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium">{product.title}</p>
                  {optionLabel ? <p className="break-words text-sm text-muted">{optionLabel}</p> : null}
                  <p className="text-sm text-muted">Quantity {quantity}</p>
                </div>
                <p className="font-semibold">{formatMoney(pricing.lineTotalCents, pricing.currency)}</p>
              </div>
            ))}
          </div>
        </section>
      ))}
      <dl className="mt-5">
        <SummaryRow label={plural(cart.totals.totalQuantity, "item")} value={total} />
        <SummaryRow label="Parcels" value={stalls.length} />
      </dl>
      <div className="figure mt-4 flex justify-between border-t border-edge pt-4 text-3xl">
        <p>Total</p>
        <p>{total}</p>
      </div>
    </aside>
  );
}
