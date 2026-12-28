"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DetailsDialog } from "@/components/account/details-dialog";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { AddressFields, DetailInput } from "@/components/checkout/detail-fields";
import { type Details, findProblems, isRight, toAddressInput } from "@/components/checkout/details";
import { useDeliverTo } from "@/components/shop/deliver-to";
import { Loading, Notice } from "@/components/ui/states";
import { useOnReturn } from "@/components/ui/use-on-return";
import { type Address, addressLines, createAddress, deleteAddress, getAddresses, setDefaultAddress, updateAddress } from "@/lib/addresses";
import { ApiError } from "@/lib/api";
import { messageFrom } from "@/lib/format";
import { countryCodeOf } from "@/lib/places";

type Open = { address: Address; to: "change" | "delete" } | { to: "add" };

/** The addresses that someone can choose at checkout, with the usual one first. */
export function AddressBook({ token }: { token: string }) {
  const { user } = useAuth();
  const usualCountry = useDeliverTo();
  // A number that couldn't be used would stop someone at a field they never touched.
  const phone = user?.phone && isRight("phone", user.phone) ? user.phone : "";
  const heading = useRef<HTMLHeadingElement>(null);
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [news, setNews] = useState<{ text: string; tone: "good" | "problem" } | null>(null);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");

    try {
      setAddresses(await getAddresses(token));
    } catch (caught) {
      setLoadError(messageFrom(caught, "We couldn’t load your addresses. Please try again."));
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);
  useOnReturn(load);

  // The button that was pressed may be gone after a change, so the keyboard goes on from here.
  useEffect(() => {
    if (news?.tone === "good" && document.activeElement === document.body) {
      heading.current?.focus();
    }
  }, [addresses, news, open]);

  /** Shows the list as it is now. */
  async function finish(text: string) {
    setNews({ text, tone: "good" });
    await load();
    setOpen(null);
  }

  /** Another window was first, so the list should say what is there now. */
  function reloadIfGone(caught: unknown): never {
    if (caught instanceof ApiError && caught.status === 404) {
      void load();
    }

    throw caught;
  }

  async function save(details: Details) {
    setNews(null);
    const input = { ...toAddressInput(details), label: details.label };

    if (open?.to === "change") {
      await updateAddress(token, open.address.id, input).catch(reloadIfGone);
    } else {
      await createAddress(token, input);
    }

    await finish(`${details.label.trim()} is saved.`);
  }

  async function remove({ id, label }: Address) {
    setNews(null);
    await deleteAddress(token, id).catch((caught) => {
      // Another tab was first.
      if (!(caught instanceof ApiError) || caught.status !== 404) {
        throw caught;
      }
    });
    await finish(`${label} is deleted.`);
  }

  async function makeUsual({ id, label }: Address) {
    setIsSaving(true);
    setNews(null);

    try {
      await setDefaultAddress(token, id).catch(reloadIfGone);
      await finish(`${label} is your usual address now.`);
    } catch (caught) {
      setNews({ text: messageFrom(caught, "We couldn’t save that. Please try again."), tone: "problem" });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="mt-12 lg:mt-14">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <h2 className="text-2xl outline-none" ref={heading} tabIndex={-1}>
          Your addresses
        </h2>
        {addresses ? (
          <button className="btn btn-outline" onClick={() => setOpen({ to: "add" })} type="button">
            Add an address
          </button>
        ) : null}
      </div>
      {news ? (
        <Notice className="mt-5" tone={news.tone}>
          {news.text}
        </Notice>
      ) : null}
      {loadError ? (
        <Notice className="mt-5">
          {loadError}{" "}
          <button className="link" onClick={() => void load()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {addresses?.length ? (
        <ul className="mt-5 border-b border-line">
          {addresses.map((address) => (
            <li className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2 border-t border-line py-4" key={address.id}>
              <div className="min-w-0 max-w-full break-words sm:max-w-md">
                <p>
                  <span className="font-semibold">{address.label}</span>
                  {address.isDefault ? <span className="text-muted">, your usual address</span> : null}
                </p>
                <address className="text-muted not-italic">
                  {addressLines(address).join(", ")}
                  {address.phone ? <span className="block">{address.phone}</span> : null}
                </address>
              </div>
              <div className="flex flex-wrap gap-x-5 text-sm">
                {address.isDefault ? null : (
                  <button
                    aria-label={`Make this the usual one: ${address.label}`}
                    className="link py-1"
                    disabled={isSaving}
                    onClick={() => void makeUsual(address)}
                    type="button"
                  >
                    Make this the usual one
                  </button>
                )}
                <button className="link py-1" onClick={() => setOpen({ address, to: "change" })} type="button">
                  Change<span className="sr-only"> {address.label}</span>
                </button>
                <button className="link py-1" onClick={() => setOpen({ address, to: "delete" })} type="button">
                  Delete<span className="sr-only"> {address.label}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : addresses ? (
        <p className="mt-5 border-y border-line py-8 text-muted">You haven’t saved an address yet. The one you type at checkout will be here too.</p>
      ) : loadError ? null : (
        <Loading>Loading your addresses...</Loading>
      )}

      {open?.to === "delete" ? (
        <DecisionDialog
          action="Yes, delete it"
          needsReason={false}
          onClose={() => setOpen(null)}
          onDecide={() => remove(open.address)}
          text={`${addressLines(open.address).join(", ")}. Orders you already placed still go there.`}
          title={`Delete ${open.address.label}?`}
        />
      ) : open ? (
        <DetailsDialog
          findProblems={(details) => findProblems(details, false)}
          onClose={() => setOpen(null)}
          onSave={save}
          start={open.to === "change" ? toDetails(open.address) : { country: usualCountry ?? "", label: addresses?.length ? "" : "Home", phone }}
          title={open.to === "change" ? `Change ${open.address.label}` : "Add an address"}
        >
          {(form) => (
            <AddressFields form={form} hasPhone>
              <DetailInput form={form} hint="Such as Home or Work." label="Name for this address" name="label" required />
            </AddressFields>
          )}
        </DetailsDialog>
      ) : null}
    </section>
  );
}

function toDetails({ city, country, label, line1, line2, phone, postalCode, state }: Address): Partial<Details> {
  return {
    label,
    line1,
    line2: line2 ?? "",
    city,
    state: state ?? "",
    country: countryCodeOf(country),
    postalCode: postalCode ?? "",
    phone: phone ?? ""
  };
}
