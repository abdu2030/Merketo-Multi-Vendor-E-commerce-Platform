import { DiscountField } from "@/components/checkout/discount-field";
import { TotalRows } from "@/components/checkout/total-rows";
import type { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import type { useDiscount } from "@/components/checkout/use-discount";
import { Price } from "@/components/products/price";
import { Awning, stallColor } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { groupByStore } from "@/lib/by-store";
import type { CartSummary } from "@/lib/cart";

export function OrderSummary({
  cart,
  discount,
  isPaying,
  quote
}: {
  cart: CartSummary;
  discount: ReturnType<typeof useDiscount>;
  isPaying: boolean;
  quote: ReturnType<typeof useCartDelivery>;
}) {
  const stalls = groupByStore(cart.items, (item) => item.product.store);

  return (
    <aside className="bg-linen px-4 py-8 sm:px-6 lg:px-12 lg:py-10">
      <h2 className="text-2xl">Your order</h2>
      {stalls.map(({ items, store }) => (
        <section aria-label={store.name} className="mt-4 bg-paper pb-4 first-of-type:mt-5" key={store.id}>
          <Awning color={stallColor(store)} />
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
                <p className="flex flex-wrap justify-end gap-x-2.5 text-right">
                  <Price currency={pricing.currency} oldPriceCents={pricing.oldUnitPriceCents && pricing.oldUnitPriceCents * quantity} priceCents={pricing.lineTotalCents} />
                </p>
              </div>
            ))}
          </div>
        </section>
      ))}
      <div className="mt-5 hidden lg:block">
        <DiscountField discount={discount} isLocked={isPaying} />
        <TotalRows cart={cart} discount={discount} quote={quote} />
      </div>
    </aside>
  );
}
