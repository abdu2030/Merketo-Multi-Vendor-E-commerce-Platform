import Link from "@/components/ui/link";
import { AddressInputs, emptyAddress, TextInput, type AddressForm } from "@/components/checkout/address-inputs";
import { signInPath } from "@/lib/after-sign-in";

export type VisitorForm = AddressForm & { email: string; fullName: string };

export const emptyVisitorForm: VisitorForm = { ...emptyAddress, email: "", fullName: "" };

/** Everything we ask of someone who buys without an account. */
export function VisitorDetails({
  onChange,
  usualCountry,
  value
}: {
  onChange: (change: Partial<VisitorForm>) => void;
  usualCountry: string | null;
  value: VisitorForm;
}) {
  return (
    <>
      <section className="mt-7 border-t border-line py-7">
        <h2 className="text-2xl">Your details</h2>
        <p className="mt-2 text-muted">
          You don’t need an account. If you have one,{" "}
          <Link className="link" href={signInPath("checkout")}>
            sign in
          </Link>{" "}
          to use the addresses you saved.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <TextInput
            autoComplete="email"
            hint="We’ll send your order here, and tell you when it’s on the way."
            label="Email"
            onChange={(email) => onChange({ email })}
            required
            type="email"
            value={value.email}
          />
          <TextInput
            autoComplete="name"
            hint="The stalls write this on your parcels."
            label="Full name"
            minLength={2}
            onChange={(fullName) => onChange({ fullName })}
            required
            value={value.fullName}
          />
        </div>
      </section>
      <section className="border-t border-line py-7">
        <h2 className="text-2xl">Deliver to</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <AddressInputs onChange={onChange} usualCountry={usualCountry} value={value} />
        </div>
      </section>
    </>
  );
}
