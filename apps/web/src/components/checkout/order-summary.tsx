import { StallDelivery } from "@/components/checkout/stall-delivery";
import { TotalRows } from "@/components/checkout/total-rows";
import type { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import { Awning, stallColor } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { groupByStore } from "@/lib/by-store";
import type { CartSummary } from "@/lib/cart";
import { formatMoney } from "@/lib/format";

export function OrderSummary({ cart, country, quote }: { cart: CartSummary; country: string | null; quote: ReturnType<typeof useCartDelivery> }) {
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
            <StallDelivery
              className="mt-3.5 border-t border-line pt-3 text-sm"
              delivery={quote.delivery}
              itemsCents={items.reduce((sum, item) => sum + item.pricing.lineTotalCents, 0)}
              storeId={store.id}
            />
          </div>
        </section>
      ))}
      {country ? (
        <div className="mt-5">
          <TotalRows cart={cart} quote={quote} />
        </div>
      ) : null}
    </aside>
  );
}
