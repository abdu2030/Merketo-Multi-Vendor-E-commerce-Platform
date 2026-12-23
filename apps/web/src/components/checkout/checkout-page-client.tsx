"use client";

import Link from "@/components/ui/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { SessionRetryCard } from "@/components/auth/session-retry";
import { ShopFrame } from "@/components/shop/shop-frame";
import { SimpleFrame } from "@/components/shop/simple-frame";
import { Awning, stallColor } from "@/components/ui/awning";
import { Field } from "@/components/ui/field";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, SummaryRow } from "@/components/ui/states";
import { Address, createAddress, getAddresses, setDefaultAddress } from "@/lib/addresses";
import { groupByStore } from "@/lib/by-store";
import { CartSummary, getCartSummary } from "@/lib/cart";
import { createCheckoutSession } from "@/lib/checkout";
import { formatMoney, messageFrom, plural } from "@/lib/format";

type AddressFormState = {
  label: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  isDefault: boolean;
};

const emptyAddressForm: AddressFormState = {
  label: "Home",
  line1: "",
  line2: "",
  city: "",
  state: "",
  country: "United States",
  postalCode: "",
  isDefault: true
};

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
        label: form.label,
        line1: form.line1,
        line2: form.line2 || undefined,
        city: form.city,
        state: form.state || undefined,
        country: form.country,
        postalCode: form.postalCode || undefined,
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

  const stalls = groupByStore(cart.items, (item) => item.product.store);
  const total = formatMoney(cart.totals.subtotalCents, cart.totals.currency ?? "USD");
  const showsAddressForm = isAddingAddress || addresses.length === 0;
  const setField = (field: keyof AddressFormState) => (value: string) => setForm((current) => ({ ...current, [field]: value }));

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
                  <TextInput autoComplete="address-line1" className="sm:col-span-2" label="Address" onChange={setField("line1")} required value={form.line1} />
                  <TextInput
                    autoComplete="address-line2"
                    className="sm:col-span-2"
                    label="Flat, floor or building (optional)"
                    onChange={setField("line2")}
                    value={form.line2}
                  />
                  <TextInput autoComplete="address-level2" label="City" onChange={setField("city")} required value={form.city} />
                  <TextInput autoComplete="address-level1" label="State or region (optional)" onChange={setField("state")} value={form.state} />
                  <TextInput autoComplete="postal-code" label="Postal code (optional)" onChange={setField("postalCode")} value={form.postalCode} />
                  <TextInput autoComplete="country-name" label="Country" onChange={setField("country")} required value={form.country} />
                  <TextInput label="Name for this address" onChange={setField("label")} required value={form.label} />
                </div>
                <label className="mt-4 flex w-fit items-center gap-2.5 py-1.5">
                  <input
                    checked={form.isDefault}
                    className="tick"
                    onChange={(event) => setForm((current) => ({ ...current, isDefault: event.target.checked }))}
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

function TextInput({
  autoComplete,
  className,
  label,
  onChange,
  required = false,
  value
}: {
  autoComplete?: string;
  className?: string;
  label: string;
  onChange: (value: string) => void;
  required?: boolean;
  value: string;
}) {
  return (
    <Field className={className} label={label}>
      <input autoComplete={autoComplete} className="field" onChange={(event) => onChange(event.target.value)} required={required} value={value} />
    </Field>
  );
}

function formatAddress(address: Address) {
  return [address.line1, address.line2, address.city, address.state, address.postalCode, address.country].filter(Boolean).join(", ");
}
