"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAuth } from "@/components/auth/auth-provider";
import { SessionRetryCard } from "@/components/auth/session-retry";
import { AddressChoice } from "@/components/checkout/address-choice";
import { CheckoutSection } from "@/components/checkout/checkout-section";
import { DeliverySection } from "@/components/checkout/delivery-section";
import { AddressFields, DetailInput, PhoneInput } from "@/components/checkout/detail-fields";
import { DetailName, DetailsForm, emptyDetails, findProblems, isRight, Problems, readProblems, toAddressInput } from "@/components/checkout/details";
import { DiscountField } from "@/components/checkout/discount-field";
import { OrderSummary } from "@/components/checkout/order-summary";
import { sumUp, TotalRows, totalWith } from "@/components/checkout/total-rows";
import { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import { useDiscount } from "@/components/checkout/use-discount";
import { Agree } from "@/components/shop/agree";
import { useDeliverTo } from "@/components/shop/deliver-to";
import { ShopFrame } from "@/components/shop/shop-frame";
import { SimpleFrame } from "@/components/shop/simple-frame";
import Link from "@/components/ui/link";
import { Empty, Loading, Notice } from "@/components/ui/states";
import { useOnReturn } from "@/components/ui/use-on-return";
import { Address, createAddress, getAddresses, setDefaultAddress } from "@/lib/addresses";
import { signInPath } from "@/lib/after-sign-in";
import { ApiError } from "@/lib/api";
import { CartSummary, getCartSummary } from "@/lib/cart";
import { createCheckoutSession, createVisitorCheckoutSession, keepTypedDetails, readTypedDetails } from "@/lib/checkout";
import { messageFrom } from "@/lib/format";

/** Starts again for each person, so that nobody sees the cart or addresses of whoever was signed in before them. */
export function CheckoutPageClient() {
  const { user } = useAuth();

  return <CheckoutPage key={user?.id ?? "visitor"} />;
}

function CheckoutPage() {
  const { accessToken, hasSessionEnded, isLoading: authLoading, isSessionUnknown, user } = useAuth();
  const formRef = useRef<HTMLFormElement>(null);
  const payButtonRef = useRef<HTMLButtonElement>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  /** Empty while someone types an address that isn't saved yet. */
  const [selectedAddressId, setSelectedAddressId] = useState("");
  // A number that couldn't be used would stop someone at a field they never touched.
  const [typed, setTyped] = useState({ ...emptyDetails, phone: user?.phone && isRight("phone", user.phone) ? user.phone : "" });
  const [isNextTimeToo, setIsNextTimeToo] = useState(true);
  const [problems, setProblems] = useState<Problems>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isPaying, setIsPaying] = useState(false);
  const [error, setError] = useState("");
  const [payError, setPayError] = useState("");
  const [hasComeBack, setHasComeBack] = useState(false);
  const [mustLookAgain, setMustLookAgain] = useState(false);
  const usualCountry = useDeliverTo();
  const details = { ...typed, country: typed.country || (usualCountry ?? "") };
  const selectedAddress = addresses.find(({ id }) => id === selectedAddressId);
  const country = selectedAddress?.country ?? details.country;
  const quote = useCartDelivery(accessToken, cart, country);
  const discount = useDiscount(accessToken, cart, country || null);

  const loadCheckout = useCallback(async () => {
    setIsLoading(true);
    setError("");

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

        return usualOf(nextAddresses);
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

  /** An order goes to the address as it is saved, so this page has to show it as it is. */
  const refreshAddresses = useCallback(async () => {
    const saved = accessToken && (await getAddresses(accessToken).catch(() => null));

    if (saved) {
      setAddresses(saved);
      // Empty means that they are typing another one.
      setSelectedAddressId((current) => (!current || saved.some(({ id }) => id === current) ? current : usualOf(saved)));
    }
  }, [accessToken]);

  useOnReturn(refreshAddresses);

  useEffect(() => {
    setHasComeBack(new URLSearchParams(window.location.search).get("checkout") === "cancelled");
  }, []);

  useEffect(() => {
    // Until we know whether someone is signed in, these could be another person's details.
    if (!authLoading && !accessToken) {
      setTyped((current) => ({ ...current, ...readTypedDetails() }));
    }
  }, [accessToken, authLoading]);

  useEffect(() => {
    // Some browsers bring this page back exactly as it was when someone left for the payment page.
    const wake = ({ persisted }: PageTransitionEvent) => persisted && setIsPaying(false);

    window.addEventListener("pageshow", wake);

    return () => window.removeEventListener("pageshow", wake);
  }, []);

  useEffect(() => {
    // The button couldn't be pressed while we looked, and the keyboard lost its place on it.
    if (mustLookAgain && !discount.isChecking && document.activeElement === document.body) {
      payButtonRef.current?.focus();
    }
  }, [discount.isChecking, mustLookAgain]);

  const handleSelectAddress = (addressId: string) => {
    setSelectedAddressId(addressId);
    setProblems({});
  };

  /** Saves the address that someone typed, so that a second try doesn't have to. */
  const saveTypedAddress = async (token: string) => {
    const address = await createAddress(token, { ...toAddressInput(details), isDefault: isNextTimeToo, label: details.label });

    setAddresses((current) => [address, ...current.map((other) => (address.isDefault ? { ...other, isDefault: false } : other))]);
    setSelectedAddressId(address.id);
    setTyped({ ...emptyDetails, phone: typed.phone });

    return address.id;
  };

  const showProblems = (found: Problems) => {
    flushSync(() => setProblems(found));
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  };

  const canPay = Boolean(
    cart?.items.length &&
      !cart.totals.invalidItemCount &&
      !cart.totals.hasStockIssues &&
      !discount.isChecking &&
      // Without a country there is no price yet, and pressing the button says that the country is missing.
      (!country || (quote.delivery && !quote.isChecking && quote.delivery.stalls.every(({ delivers }) => delivers)))
  );

  const handlePay = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!canPay || isPaying) {
      return;
    }

    setMustLookAgain(discount.isUntried);

    // Someone who typed a code and forgot to press Apply still wants it.
    if (discount.isUntried) {
      discount.apply();
      return;
    }

    const found = selectedAddress ? {} : findProblems(details, !accessToken);

    setPayError("");

    if (Object.keys(found).length || !cart || !quote.delivery) {
      showProblems(found);
      return;
    }

    const terms = {
      discountCode: discount.applied?.code,
      expected: {
        totalCents: sumUp(cart, quote, discount.applied).totalCents,
        arrivals: quote.delivery.stalls.flatMap(({ arrivesTo }) => arrivesTo ?? [])
      }
    };

    setIsPaying(true);
    setProblems({});

    try {
      if (!accessToken) {
        keepTypedDetails(typed);
      } else if (selectedAddress && !selectedAddress.isDefault) {
        // The one they pay with is there next time. If that can't be saved, this order still goes where they said.
        void setDefaultAddress(accessToken, selectedAddress.id).catch(() => undefined);
      }

      const { url } = accessToken
        ? await createCheckoutSession(accessToken, selectedAddress?.id ?? (await saveTypedAddress(accessToken)), terms)
        : await createVisitorCheckoutSession({ ...toAddressInput(details), ...terms, email: details.email.trim(), fullName: details.fullName });

      if (!url) {
        throw new Error("We couldn’t open the payment page. Please try again.");
      }

      window.location.assign(url);
    } catch (caught) {
      const refused = readProblems(caught);

      if (caught instanceof ApiError && caught.status === 409) {
        // Something here isn't true any more, so show what is.
        await getCartSummary(accessToken).then(setCart, () => undefined);
      }

      if (selectedAddress) {
        await refreshAddresses();
      }

      setIsPaying(false);

      if (Object.keys(refused).length) {
        showProblems(refused);
      } else {
        setPayError(messageFrom(caught, "We couldn’t open the payment page. Please try again."));
      }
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
        <div className={columns}>
          <div className={firstColumn}>
            {pageTitle}
            <Loading>Loading your checkout...</Loading>
          </div>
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
                <Link className="btn" href={payError && accessToken ? "/dashboard/orders" : "/products"}>
                  {payError && accessToken ? "See your orders" : "Find something you like"}
                </Link>
              }
              isPage
              title="Your cart is empty"
            >
              {payError}
            </Empty>
          )}
        </div>
      </CheckoutFrame>
    );
  }

  const form: DetailsForm = {
    change: (name: DetailName, value: string) => {
      setTyped((current) => ({ ...current, [name]: value }));
      setProblems((current) => ({ ...current, [name]: undefined }));
    },
    details,
    problems
  };

  return (
    <CheckoutFrame>
      <div className={columns}>
        <div className={firstColumn}>
          {pageTitle}
          {hasComeBack ? (
            <Notice className="mt-6" tone="good">
              You haven’t paid. Your cart is still saved, so you can try again.
            </Notice>
          ) : null}

          <form className="mt-7" noValidate onSubmit={handlePay} ref={formRef}>
            {/* What is on the page has to stay what is being paid for. */}
            <fieldset className="min-w-0" disabled={isPaying}>
              <CheckoutSection title="Contact">
                {accessToken ? (
                  <p className="mt-3 break-words">We’ll send your order to {user?.email}.</p>
                ) : (
                  <>
                    <div className="mt-5 grid gap-4 sm:grid-cols-2">
                      <DetailInput
                        autoComplete="email"
                        form={form}
                        hint="We’ll send your order here, and tell you when it’s on the way."
                        label="Email"
                        name="email"
                        required
                        type="email"
                      />
                      <PhoneInput form={form} />
                    </div>
                    <p className="mt-4 text-muted">
                      You don’t need an account.{" "}
                      <Link className="link text-ink" href={signInPath("checkout")}>
                        Sign in instead
                      </Link>{" "}
                      to use the addresses you saved.
                    </p>
                  </>
                )}
              </CheckoutSection>

              <CheckoutSection title="Deliver to">
                {addresses.length ? <AddressChoice addresses={addresses} onSelect={handleSelectAddress} selectedId={selectedAddressId} /> : null}
                {selectedAddress ? null : accessToken ? (
                  <>
                    <AddressFields form={form} hasPhone>
                      <DetailInput form={form} hint="Such as Home or Work." label="Name for this address" name="label" required />
                    </AddressFields>
                    {addresses.length ? (
                      <label className="mt-4 flex w-fit items-center gap-2.5 py-1.5">
                        <input checked={isNextTimeToo} className="tick" onChange={(event) => setIsNextTimeToo(event.target.checked)} type="checkbox" />
                        Use this address next time
                      </label>
                    ) : null}
                  </>
                ) : (
                  <AddressFields form={form}>
                    <DetailInput autoComplete="name" form={form} hint="The stalls write this on your parcels." label="Full name" name="fullName" required />
                  </AddressFields>
                )}
              </CheckoutSection>

              <DeliverySection cart={cart} quote={quote} />

              <CheckoutSection title="Payment">
                <p className="mt-3">You’ll enter your card on Stripe’s secure page, then come straight back here.</p>
                {/* On a wide screen, the order beside the form has the same rows. */}
                <div className="mt-5 lg:hidden">
                  <DiscountField discount={discount} />
                  <TotalRows cart={cart} discount={discount} quote={quote} />
                </div>
                {cart.totals.invalidItemCount || cart.totals.hasStockIssues ? (
                  <Notice className="mt-5">
                    Something in your cart can’t be bought right now.{" "}
                    <Link className="link" href="/cart">
                      Check your cart
                    </Link>
                  </Notice>
                ) : null}
                {payError ? <Notice className="mt-5">{payError}</Notice> : null}
                {mustLookAgain && !discount.isChecking ? (
                  <Notice className="mt-5" tone="good">
                    We’ve looked up your discount code first. Check the total, then press the button again.
                  </Notice>
                ) : null}
                <button className="btn mt-5 h-[60px] w-full text-lg" disabled={!canPay} ref={payButtonRef} type="submit">
                  {isPaying ? "Opening the payment page..." : `Continue to Stripe, ${totalWith(cart, quote, discount.applied)}`}
                </button>
                <p className="mb-2 mt-3 text-sm text-muted">We hold your items for 30 minutes while you pay.</p>
                <Agree by="paying" />
              </CheckoutSection>
            </fieldset>
          </form>
        </div>

        <OrderSummary cart={cart} discount={discount} isPaying={isPaying} quote={quote} />
      </div>
    </CheckoutFrame>
  );
}

/** The one that is chosen until someone picks another. */
function usualOf(addresses: Address[]) {
  return addresses.find(({ isDefault }) => isDefault)?.id ?? addresses[0]?.id ?? "";
}

// The same while the page loads, so that its title is there at once and stays where it is.
const columns = "grid flex-1 lg:grid-cols-[1fr_540px]";
const firstColumn = "min-w-0 px-4 py-8 sm:px-6 lg:py-10 lg:pl-12 lg:pr-[72px] 2xl:pl-[calc((100vw-90rem)/2+3rem)]";
const pageTitle = <h1 className="text-4xl lg:text-5xl">Checkout</h1>;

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
