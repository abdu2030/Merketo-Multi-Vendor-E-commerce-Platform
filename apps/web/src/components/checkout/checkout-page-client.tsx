"use client";

import Link from "@/components/ui/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { SessionRetryCard } from "@/components/auth/session-retry";
import { AddressForm, AddressInputs, emptyAddress, TextInput, toAddressInput } from "@/components/checkout/address-inputs";
import { OrderSummary } from "@/components/checkout/order-summary";
import { ShopFrame } from "@/components/shop/shop-frame";
import { SimpleFrame } from "@/components/shop/simple-frame";
import { Empty, Loading, Notice } from "@/components/ui/states";
import { Address, createAddress, getAddresses, setDefaultAddress } from "@/lib/addresses";
import { CartSummary, getCartSummary } from "@/lib/cart";
import { createCheckoutSession } from "@/lib/checkout";
import { formatMoney, messageFrom } from "@/lib/format";

type AddressFormState = AddressForm & { label: string; isDefault: boolean };

const emptyAddressForm: AddressFormState = { ...emptyAddress, label: "Home", isDefault: true };

export function CheckoutPageClient() {
  const { accessToken, isLoading: authLoading, isSessionUnknown } = useAuth();
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [form, setForm] = useState<AddressFormState>(emptyAddressForm);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isAddingAddress, setIsAddingAddress] = useState(false);

  const loadCheckout = useCallback(async () => {
    if (!accessToken) {
      setCart(null);
      setAddresses([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const [nextCart, nextAddresses] = await Promise.all([
        getCartSummary(accessToken),
        getAddresses(accessToken)
      ]);
      setCart(nextCart);
      setAddresses(nextAddresses);
      setSelectedAddressId((current) => {
        if (current && nextAddresses.some((address) => address.id === current)) {
          return current;
        }

        return nextAddresses.find((address) => address.isDefault)?.id ?? nextAddresses[0]?.id ?? "";
      });
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your checkout. Please try again."));
    } finally {
      setIsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!authLoading && !isSessionUnknown) {
      void loadCheckout();
    }
  }, [authLoading, isSessionUnknown, loadCheckout]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);

    if (query.get("checkout") === "cancelled") {
      setNotice("You haven’t paid. Your cart is still saved, so you can try again.");
    }
  }, []);

  const canCheckout = useMemo(() => {
    return Boolean(
      accessToken &&
        selectedAddressId &&
        cart &&
        cart.items.length > 0 &&
        cart.totals.invalidItemCount === 0 &&
        !cart.totals.hasStockIssues
    );
  }, [accessToken, cart, selectedAddressId]);

  const handleCreateAddress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!accessToken || isSavingAddress) {
      return;
    }

    setIsSavingAddress(true);
    setError(null);

    try {
      const address = await createAddress(accessToken, {
        ...toAddressInput(form),
        label: form.label,
        isDefault: form.isDefault
      });
      const nextAddresses = await getAddresses(accessToken);

      setAddresses(nextAddresses);
      setSelectedAddressId(address.id);
      setForm({ ...emptyAddressForm, isDefault: false });
      setIsAddingAddress(false);
      setNotice("Your address is saved.");
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t save that address. Please try again."));
    } finally {
      setIsSavingAddress(false);
    }
  };

  const handleSelectAddress = async (addressId: string) => {
    if (!accessToken) {
      return;
    }

    setSelectedAddressId(addressId);

    try {
      const selected = addresses.find((address) => address.id === addressId);

      if (selected && !selected.isDefault) {
        await setDefaultAddress(accessToken, addressId);
        setAddresses(await getAddresses(accessToken));
      }
    } catch {
      setAddresses((current) => current.map((address) => ({ ...address, isDefault: address.id === addressId })));
    }
  };

  const handleCheckout = async () => {
    if (!accessToken || !canCheckout || isRedirecting) {
      return;
    }

    setIsRedirecting(true);
    setError(null);

    try {
      const session = await createCheckoutSession(accessToken, selectedAddressId);

      if (!session.url) {
        throw new Error("We couldn’t open the payment page. Please try again.");
      }

      window.location.assign(session.url);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t open the payment page. Please try again."));
      setIsRedirecting(false);
    }
  };

  if (isSessionUnknown) {
    return (
      <ShopFrame>
        <SessionRetryCard title="We couldn’t load your checkout" />
      </ShopFrame>
    );
  }

  if (authLoading || (isLoading && !cart)) {
    return (
      <CheckoutFrame>
        <div className="page">
          <Loading>Loading your checkout...</Loading>
        </div>
      </CheckoutFrame>
    );
  }

  if (!accessToken) {
    return (
      <CheckoutFrame>
        <div className="page py-12">
          <Empty
            action={
              <Link className="btn" href="/login">
                Sign in
              </Link>
            }
            isPage
            title="Sign in to check out"
          >
            Your cart and your addresses are saved to your account.
          </Empty>
        </div>
      </CheckoutFrame>
    );
  }

  if (!cart) {
    return (
      <CheckoutFrame>
        <div className="page py-12">
          <Empty
            action={
              <button className="btn" onClick={() => void loadCheckout()} type="button">
                Try again
              </button>
            }
            isPage
            title="We couldn’t load your checkout"
          >
            {error}
          </Empty>
        </div>
      </CheckoutFrame>
    );
  }

  const total = formatMoney(cart.totals.subtotalCents, cart.totals.currency ?? "USD");
  const showsAddressForm = isAddingAddress || addresses.length === 0;
  const change = (changed: Partial<AddressFormState>) => setForm((current) => ({ ...current, ...changed }));

  return (
    <CheckoutFrame>
      <div className="grid flex-1 lg:grid-cols-[1fr_540px]">
        <div className="min-w-0 px-4 py-8 sm:px-6 lg:py-10 lg:pl-12 lg:pr-[72px] 2xl:pl-[calc((100vw-90rem)/2+3rem)]">
          <h1 className="text-4xl lg:text-5xl">Checkout</h1>
          {error ? <Notice className="mt-6">{error}</Notice> : null}
          {notice ? (
            <Notice className="mt-6" tone="good">
              {notice}
            </Notice>
          ) : null}

          <section className="mt-7 border-t border-line py-7">
            <h2 className="text-2xl">Deliver to</h2>
            {addresses.length ? (
              <fieldset className="mt-4 grid gap-2.5">
                <legend className="sr-only">Choose an address</legend>
                {addresses.map((address) => (
                  <AddressOption
                    address={address}
                    isSelected={selectedAddressId === address.id}
                    key={address.id}
                    onSelect={() => void handleSelectAddress(address.id)}
                  />
                ))}
              </fieldset>
            ) : null}
            {showsAddressForm ? (
              <form className="mt-5" onSubmit={handleCreateAddress}>
                {addresses.length ? <h3 className="mb-4 text-xl">New address</h3> : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <AddressInputs onChange={change} value={form} />
                  <TextInput label="Name for this address" minLength={2} onChange={(label) => change({ label })} required value={form.label} />
                </div>
                <label className="mt-4 flex w-fit items-center gap-2.5 py-1.5">
                  <input
                    checked={form.isDefault}
                    className="tick"
                    onChange={(event) => change({ isDefault: event.target.checked })}
                    type="checkbox"
                  />
                  Use this address next time
                </label>
                <div className="mt-4 flex flex-wrap items-center gap-5">
                  <button className="btn btn-outline" disabled={isSavingAddress} type="submit">
                    {isSavingAddress ? "Saving..." : "Save address"}
                  </button>
                  {addresses.length ? (
                    <button className="link" onClick={() => setIsAddingAddress(false)} type="button">
                      Cancel
                    </button>
                  ) : null}
                </div>
              </form>
            ) : (
              <button className="link mt-4 py-2" onClick={() => setIsAddingAddress(true)} type="button">
                Add another address
              </button>
            )}
          </section>

          <section className="border-t border-line py-7">
            <h2 className="text-2xl">Payment</h2>
            <p className="mt-3">You’ll enter your card on Stripe’s secure page, then come straight back here.</p>
            {!cart.items.length ? (
              <Notice className="mt-5">
                Your cart is empty.{" "}
                <Link className="link" href="/products">
                  Find something you like
                </Link>
              </Notice>
            ) : cart.totals.invalidItemCount || cart.totals.hasStockIssues ? (
              <Notice className="mt-5">
                Something in your cart has sold out or changed.{" "}
                <Link className="link" href="/cart">
                  Check your cart
                </Link>
              </Notice>
            ) : null}
            <button
              className="btn mt-5 h-[60px] w-full text-lg"
              disabled={!canCheckout || isRedirecting}
              onClick={() => void handleCheckout()}
              type="button"
            >
              {isRedirecting ? "Opening the payment page..." : `Continue to Stripe, ${total}`}
            </button>
            <p className="mt-3 text-sm text-muted">
              {selectedAddressId ? "We hold your items for 30 minutes while you pay." : "Save an address first, so the stalls know where to send your order."}
            </p>
          </section>
        </div>

        <OrderSummary cart={cart} total={total} />
      </div>
    </CheckoutFrame>
  );
}

function CheckoutFrame({ children }: { children: React.ReactNode }) {
  return (
    <SimpleFrame
      aside={
        <>
          <p className="hidden text-muted sm:block">Secure checkout</p>
          <Link className="link" href="/cart">
            Back to cart
          </Link>
        </>
      }
    >
      {children}
    </SimpleFrame>
  );
}

function AddressOption({ address, isSelected, onSelect }: { address: Address; isSelected: boolean; onSelect: () => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded border border-edge px-4 py-3.5 has-[:checked]:border-2 has-[:checked]:border-green has-[:checked]:px-[15px] has-[:checked]:py-[13px]">
      <input checked={isSelected} className="tick mt-[3px]" name="address" onChange={onSelect} type="radio" value={address.id} />
      <span className="min-w-0 break-words">
        <span className="font-semibold">{address.label}</span>
        {address.isDefault ? <span className="text-muted">, your usual address</span> : null}
        <span className="block text-muted">{formatAddress(address)}</span>
      </span>
    </label>
  );
}

function formatAddress(address: Address) {
  return [address.line1, address.line2, address.city, address.state, address.postalCode, address.country].filter(Boolean).join(", ");
}
