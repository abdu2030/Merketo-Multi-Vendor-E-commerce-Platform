"use client";

import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAuth } from "@/components/auth/auth-provider";
import { SessionRetryCard } from "@/components/auth/session-retry";
import { StallDelivery } from "@/components/checkout/stall-delivery";
import { TotalRows, totalWith } from "@/components/checkout/total-rows";
import { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import { Price } from "@/components/products/price";
import { DeliverTo, useDeliverTo } from "@/components/shop/deliver-to";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Awning, stallColor } from "@/components/ui/awning";
import { moveOnTo } from "@/components/ui/move-to";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { signInPath } from "@/lib/after-sign-in";
import { groupByStore } from "@/lib/by-store";
import { CartItem, CartSummary, getCartSummary, removeCartItem, updateCartItem } from "@/lib/cart";
import { formatMoney, messageFrom } from "@/lib/format";
import { describePause } from "@/lib/named-stall";

/** Starts again for each person, so that nobody sees the cart of whoever was signed in before them. */
export function CartPageClient() {
  const { user } = useAuth();

  return <CartPage key={user?.id ?? "visitor"} />;
}

function CartPage() {
  const router = useRouter();
  const { accessToken, hasSessionEnded, isLoading: authLoading, isSessionUnknown } = useAuth();
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [removed, setRemoved] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const country = useDeliverTo();
  const quote = useCartDelivery(accessToken, cart, country);

  const loadCart = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      setCart(await getCartSummary(accessToken));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your cart. Please try again."));
    } finally {
      setIsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!authLoading && !isSessionUnknown) {
      void loadCart();
    }
  }, [authLoading, isSessionUnknown, loadCart]);

  const canCheckout = useMemo(() => {
    return Boolean(cart && cart.items.length > 0 && cart.totals.invalidItemCount === 0 && !cart.totals.hasStockIssues);
  }, [cart]);

  const updateQuantity = async (item: CartItem, quantity: number) => {
    if (pendingItemId) {
      return;
    }

    const nextQuantity = Math.max(1, Math.min(quantity, item.stock.availableQuantity || quantity));

    if (nextQuantity === item.quantity) {
      return;
    }

    setPendingItemId(item.id);
    setError(null);

    try {
      setCart(await updateCartItem(accessToken, item.id, nextQuantity));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t change the quantity. Please try again."));
    } finally {
      setPendingItemId(null);
    }
  };

  const removeItem = async (item: CartItem) => {
    if (pendingItemId) {
      return;
    }

    const names = () => [...(list.current?.querySelectorAll<HTMLElement>("[data-line]") ?? [])];
    const place = names().findIndex(({ dataset }) => dataset.line === item.id);

    setPendingItemId(item.id);
    setError(null);
    setRemoved("");

    try {
      const next = await removeCartItem(accessToken, item.id);

      flushSync(() => {
        setCart(next);
        setRemoved(`${nameOf(item)} is out of your cart.`);
      });
      // The button they pressed is gone, so go to whatever took its place.
      moveOnTo(names()[Math.min(place, names().length - 1)] ?? list.current?.querySelector("h2"));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t remove that. Please try again."));
    } finally {
      setPendingItemId(null);
    }
  };

  const handleCheckout = () => {
    if (!canCheckout) {
      return;
    }

    router.push("/checkout");
  };

  if (isSessionUnknown) {
    return (
      <ShopFrame>
        <SessionRetryCard title="We couldn’t load your cart" />
      </ShopFrame>
    );
  }

  if (authLoading || (isLoading && !cart)) {
    return (
      <CartFrame>
        <Loading>Loading your cart...</Loading>
      </CartFrame>
    );
  }

  if (!cart) {
    return (
      <CartFrame>
        <Empty
          action={
            <button className="btn" onClick={() => void loadCart()} type="button">
              Try again
            </button>
          }
          title="We couldn’t load your cart"
        >
          {error}
        </Empty>
      </CartFrame>
    );
  }

  if (!cart.items.length && hasSessionEnded) {
    return (
      <CartFrame>
        <Empty
          action={
            <Link className="btn" href={signInPath("cart")}>
              Sign in
            </Link>
          }
          title="You’ve been signed out"
        >
          Sign in again to see the cart in your account.
        </Empty>
      </CartFrame>
    );
  }

  if (!cart.items.length) {
    return (
      <CartFrame news={removed} ref={list}>
        <Empty
          action={
            <>
              <Link className="btn" href="/products?sort=newest">
                Shop new in
              </Link>
              {accessToken ? null : (
                <Link className="link" href={signInPath("cart")}>
                  Sign in to see the cart in your account
                </Link>
              )}
            </>
          }
          title="Your cart is empty"
        >
          Fill it from as many stalls as you like, and pay once.
        </Empty>
      </CartFrame>
    );
  }

  const stalls = groupByStore(cart.items, (item) => item.product.store);
  const total = totalWith(cart, quote);

  return (
    <CartFrame news={removed} ref={list}>
      {error ? <Notice className="mb-6">{error}</Notice> : null}
      <div className="grid gap-8 pb-20 lg:grid-cols-[1fr_380px] lg:items-start lg:gap-14 lg:pb-0">
        <div className="grid min-w-0 gap-5">
          {stalls.map(({ items, store }) => (
            <section aria-label={store.name} className="min-w-0 border border-t-0 border-line" key={store.id}>
              <Awning color={stallColor(store)} />
              <div className="px-3.5 pb-2 pt-2.5 sm:px-6">
                <Link className="inline-block py-1 font-semibold underline-offset-4 hover:underline" href={`/stalls/${store.slug}`}>
                  {store.name}
                </Link>
                {store.pause ? <p className="pb-2 text-sm font-semibold text-tomato">{describePause(store.name, store.pause)}</p> : null}
                {items.map((item) => (
                  <CartLine
                    isPending={pendingItemId === item.id}
                    item={item}
                    key={item.id}
                    onRemove={() => void removeItem(item)}
                    onUpdateQuantity={(quantity) => void updateQuantity(item, quantity)}
                  />
                ))}
                <StallDelivery
                  className="border-t border-line py-3 text-sm"
                  delivery={quote.delivery}
                  isPaused={Boolean(store.pause)}
                  itemsCents={items.reduce((sum, item) => sum + item.pricing.lineTotalCents, 0)}
                  storeId={store.id}
                />
              </div>
            </section>
          ))}
        </div>

        <aside className="lg:bg-linen lg:p-8">
          <h2 className="text-2xl">Your order</h2>
          {country ? (
            <>
              <p className="mt-2 flex flex-wrap items-center gap-x-1.5">
                Deliver to <DeliverTo className="py-1.5" country={country} />
              </p>
              <div className="mt-2">
                <TotalRows cart={cart} quote={quote} />
              </div>
            </>
          ) : null}
          {canCheckout ? null : <Notice className="mt-4 lg:bg-paper">Something here can’t be bought right now. Change or remove it, then check out.</Notice>}
          <div className="bottom-bar fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper px-4 py-3 lg:static lg:mt-6 lg:border-0 lg:bg-transparent lg:p-0">
            <button className="btn w-full" disabled={!canCheckout} onClick={handleCheckout} type="button">
              Check out, {total}
            </button>
          </div>
          <p className="mt-4 text-sm text-muted">Each stall sends its own parcel. You pay once, on Stripe’s secure page. You can add a discount code when you check out.</p>
          {accessToken ? null : (
            <p className="mt-3 text-sm text-muted">
              You don’t need an account to buy. If you have one,{" "}
              <Link className="link" href={signInPath("cart")}>
                sign in
              </Link>{" "}
              and this cart joins the one you have there.
            </p>
          )}
        </aside>
      </div>
    </CartFrame>
  );
}

function CartFrame({ children, news, ref }: { children: React.ReactNode; news?: string; ref?: React.Ref<HTMLDivElement> }) {
  return (
    <ShopFrame>
      <div className="page pt-7 lg:pt-10">
        <PageHead title="Cart" />
        <p className="sr-only" role="status">
          {news}
        </p>
        <div className="mt-6 lg:mt-8" ref={ref}>
          {children}
        </div>
      </div>
    </ShopFrame>
  );
}

const step = "grid h-full w-10 place-items-center text-lg hover:bg-linen disabled:cursor-not-allowed disabled:text-edge";
const stepIsOff = "cursor-not-allowed text-edge hover:bg-transparent";

function nameOf({ optionLabel, product }: CartItem) {
  return optionLabel ? `${product.title}, ${optionLabel}` : product.title;
}

function CartLine({
  item,
  isPending,
  onRemove,
  onUpdateQuantity
}: {
  item: CartItem;
  isPending: boolean;
  onRemove: () => void;
  onUpdateQuantity: (quantity: number) => void;
}) {
  const { optionLabel, pricing, product, quantity, stock, validation } = item;
  const name = nameOf(item);
  const isFewest = quantity <= 1;
  const isMost = quantity >= Math.max(1, stock.availableQuantity) || Boolean(product.store.pause);
  // The stall says it once, above everything that comes from there.
  const issues = validation.issues.filter(({ code }) => code !== "STALL_PAUSED");

  return (
    <article className="flex gap-3.5 border-t border-line py-4 first-of-type:border-t-0 sm:gap-5">
      <Link aria-hidden="true" className="flex-none" href={`/products/${product.slug}`} tabIndex={-1}>
        <Photo alt="" className="h-[84px] w-[84px] sm:h-28 sm:w-28" src={product.image?.url} />
      </Link>
      <div className="min-w-0 flex-1">
        <Link className="inline-block break-words py-0.5 font-medium underline-offset-4 hover:underline" data-line={item.id} href={`/products/${product.slug}`}>
          {product.title}
        </Link>
        {optionLabel ? <p className="break-words text-sm text-muted">{optionLabel}</p> : null}
        {quantity > 1 ? <p className="text-sm text-muted">{formatMoney(pricing.unitPriceCents, pricing.currency)} each</p> : null}
        {issues.map((issue) => (
          <p className="mt-1 text-sm font-semibold text-tomato" key={issue.code}>
            {issue.message}
          </p>
        ))}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-5">
            <div className="flex h-11 items-center rounded border border-edge font-semibold sm:h-[38px]">
              {/* A button that has gone as far as it can isn't switched off, or the keyboard would lose its place on it. */}
              <button
                aria-disabled={isFewest}
                aria-label={`One fewer ${name}`}
                className={`${step} ${isFewest ? stepIsOff : ""}`}
                disabled={isPending}
                onClick={() => (isFewest ? undefined : onUpdateQuantity(quantity - 1))}
                type="button"
              >
                −
              </button>
              <span aria-label={`Quantity ${quantity}`} className="min-w-7 text-center" role="status">
                {quantity}
              </span>
              <button
                aria-disabled={isMost}
                aria-label={`One more ${name}`}
                className={`${step} ${isMost ? stepIsOff : ""}`}
                disabled={isPending}
                onClick={() => (isMost ? undefined : onUpdateQuantity(quantity + 1))}
                type="button"
              >
                +
              </button>
            </div>
            <button className="link py-2 text-sm" disabled={isPending} onClick={onRemove} type="button">
              Remove<span className="sr-only"> {name}</span>
            </button>
          </div>
          <p className="flex flex-wrap justify-end gap-x-2.5 text-right">
            <Price currency={pricing.currency} oldPriceCents={pricing.oldUnitPriceCents && pricing.oldUnitPriceCents * quantity} priceCents={pricing.lineTotalCents} />
          </p>
        </div>
      </div>
    </article>
  );
}
