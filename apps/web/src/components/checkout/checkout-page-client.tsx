"use client";

import Link from "@/components/ui/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { SessionRetryCard } from "@/components/auth/session-retry";
import { AddressForm, AddressInputs, emptyAddress, TextInput, toAddressInput } from "@/components/checkout/address-inputs";
import { OrderSummary } from "@/components/checkout/order-summary";
import { totalWith } from "@/components/checkout/total-rows";
import { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import { emptyVisitorForm, VisitorDetails } from "@/components/checkout/visitor-details";
import { useDeliverTo } from "@/components/shop/deliver-to";
import { ShopFrame } from "@/components/shop/shop-frame";
import { SimpleFrame } from "@/components/shop/simple-frame";
import { Empty, Loading, Notice } from "@/components/ui/states";
import { Address, createAddress, getAddresses, setDefaultAddress } from "@/lib/addresses";
import { signInPath } from "@/lib/after-sign-in";
import { ApiError } from "@/lib/api";
import { CartSummary, getCartSummary } from "@/lib/cart";
import { CheckoutSession, createCheckoutSession, createVisitorCheckoutSession, ExpectedPayment, keepTypedDetails, readTypedDetails } from "@/lib/checkout";
import { messageFrom } from "@/lib/format";

type AddressFormState = AddressForm & { label: string; isDefault: boolean };

const emptyAddressForm: AddressFormState = { ...emptyAddress, label: "Home", isDefault: true };

/** Starts again for each person, so that nobody sees the cart or addresses of whoever was signed in before them. */
export function CheckoutPageClient() {
  const { user } = useAuth();

  return <CheckoutPage key={user?.id ?? "visitor"} />;
}

function CheckoutPage() {
  const { accessToken, hasSessionEnded, isLoading: authLoading, isSessionUnknown } = useAuth();
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [form, setForm] = useState<AddressFormState>(emptyAddressForm);
  const [visitor, setVisitor] = useState(emptyVisitorForm);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payError, setPayError] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [isAddingAddress, setIsAddingAddress] = useState(false);
  const usualCountry = useDeliverTo();
  const selectedAddress = addresses.find(({ id }) => id === selectedAddressId);
  const typedCountry = (accessToken ? form : visitor).country || usualCountry;
  // Someone without a saved address sees the price for the country in the form.
  const country = selectedAddress?.country ?? typedCountry;
  const quote = useCartDelivery(accessToken, cart, country);
  const unreachable = quote.delivery?.stalls.filter(({ delivers }) => !delivers) ?? [];

  const loadCheckout = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const [nextCart, nextAddresses] = await Promise.all([
        getCartSummary(accessToken),
        accessToken ? getAddresses(accessToken) : []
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

    setVisitor((current) => ({ ...current, ...readTypedDetails() }));
  }, []);

  const canCheckout = Boolean(
    (selectedAddressId || !accessToken) &&
      cart &&
      cart.items.length > 0 &&
      cart.totals.invalidItemCount === 0 &&
      !cart.totals.hasStockIssues &&
      quote.delivery &&
      !quote.isChecking &&
      !unreachable.length
  );

  const handleCreateAddress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!accessToken || isSavingAddress) {
      return;
    }

    setIsSavingAddress(true);
    setError(null);

    try {
      const address = await createAddress(accessToken, {
        ...toAddressInput(form, typedCountry),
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

  const pay = async (openCheckout: (expected: ExpectedPayment) => Promise<CheckoutSession>) => {
    if (!canCheckout || isRedirecting || !cart || !quote.delivery) {
      return;
    }

    const { stalls, totalCents } = quote.delivery;

    setIsRedirecting(true);
    setPayError("");

    try {
      const session = await openCheckout({
        totalCents: cart.totals.subtotalCents + totalCents,
        arrivals: stalls.flatMap(({ arrivesTo }) => arrivesTo ?? [])
      });

      if (!session.url) {
        throw new Error("We couldn’t open the payment page. Please try again.");
      }

      window.location.assign(session.url);
    } catch (caught) {
      const fieldProblems = caught instanceof ApiError ? caught.fields.flatMap(({ messages }) => messages).join(" ") : "";

      setPayError(fieldProblems || messageFrom(caught, "We couldn’t open the payment page. Please try again."));

      if (caught instanceof ApiError && caught.status === 409) {
        // Something here isn't true any more, so show what is.
        await getCartSummary(accessToken).then(setCart, () => undefined);
      }

      setIsRedirecting(false);
    }
  };

  const handleVisitorPay = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    keepTypedDetails(visitor);
    void pay((expected) =>
      createVisitorCheckoutSession({ ...toAddressInput(visitor, typedCountry), email: visitor.email.trim(), expected, fullName: visitor.fullName.trim() })
    );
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

  if (!cart.items.length) {
    return (
      <CheckoutFrame>
        <div className="page py-12">
          {hasSessionEnded ? (
            <Empty
              action={
                <Link className="btn" href={signInPath("checkout")}>
                  Sign in
                </Link>
              }
              isPage
              title="You’ve been signed out"
            >
              Sign in again to check out with the cart in your account.
            </Empty>
          ) : (
            <Empty
              action={
                <Link className="btn" href="/products">
                  Find something you like
                </Link>
              }
              isPage
              title="Your cart is empty"
            />
          )}
        </div>
      </CheckoutFrame>
    );
  }

  const total = totalWith(cart, quote);
  const showsAddressForm = isAddingAddress || addresses.length === 0;
  const change = (changed: Partial<AddressFormState>) => setForm((current) => ({ ...current, ...changed }));

  const payment = (
    <section className="border-t border-line py-7">
      <h2 className="text-2xl">Payment</h2>
      <p className="mt-3">You’ll enter your card on Stripe’s secure page, then come straight back here.</p>
      {cart.totals.invalidItemCount || cart.totals.hasStockIssues ? (
        <Notice className="mt-5">
          Something in your cart has sold out or changed.{" "}
          <Link className="link" href="/cart">
            Check your cart
          </Link>
        </Notice>
      ) : null}
      {unreachable.length ? (
        <Notice className="mt-5">
          {unreachable.map(({ storeName }) => storeName).join(" and ")} {unreachable.length === 1 ? "doesn’t" : "don’t"} deliver to {quote.delivery?.country}. Choose
          another address, or{" "}
          <Link className="link" href="/cart">
            take those things out of your cart
          </Link>
          .
        </Notice>
      ) : null}
      {payError ? <Notice className="mt-5">{payError}</Notice> : null}
      <button
        className="btn mt-5 h-[60px] w-full text-lg"
        disabled={!canCheckout || isRedirecting}
        onClick={accessToken ? () => void pay((expected) => createCheckoutSession(accessToken, selectedAddressId, expected)) : undefined}
        type={accessToken ? "button" : "submit"}
      >
        {isRedirecting ? "Opening the payment page..." : `Continue to Stripe, ${total}`}
      </button>
      <p className="mt-3 text-sm text-muted">
        {selectedAddressId || !accessToken ? "We hold your items for 30 minutes while you pay." : "Save an address first, so the stalls know where to send your order."}
      </p>
    </section>
  );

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

          {accessToken ? (
            <>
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
                      <AddressInputs onChange={change} usualCountry={usualCountry} value={form} />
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
              {payment}
            </>
          ) : (
            <form onSubmit={handleVisitorPay}>
              <VisitorDetails onChange={(changed) => setVisitor((current) => ({ ...current, ...changed }))} usualCountry={usualCountry} value={visitor} />
              {payment}
            </form>
          )}
        </div>

        <OrderSummary cart={cart} country={country} quote={quote} />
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
