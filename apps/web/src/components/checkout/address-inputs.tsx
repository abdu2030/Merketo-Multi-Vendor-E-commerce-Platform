import { Field } from "@/components/ui/field";
import type { CreateAddressInput } from "@/lib/addresses";

export type AddressForm = {
  line1: string;
  line2: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
};

export const emptyAddress: AddressForm = { line1: "", line2: "", city: "", state: "", country: "United States", postalCode: "" };

/** The API wants the optional parts left out rather than empty. */
export function toAddressInput({ city, country, line1, line2, postalCode, state }: AddressForm): Omit<CreateAddressInput, "label"> {
  return { line1, line2: line2 || undefined, city, state: state || undefined, country, postalCode: postalCode || undefined };
}

export function AddressInputs({ onChange, value }: { onChange: (change: Partial<AddressForm>) => void; value: AddressForm }) {
  const input = (field: keyof AddressForm) => ({ onChange: (text: string) => onChange({ [field]: text }), value: value[field] });

  return (
    <>
      <TextInput autoComplete="address-line1" className="sm:col-span-2" label="Address" minLength={5} required {...input("line1")} />
      <TextInput autoComplete="address-line2" className="sm:col-span-2" label="Flat, floor or building (optional)" {...input("line2")} />
      <TextInput autoComplete="address-level2" label="City" minLength={2} required {...input("city")} />
      <TextInput autoComplete="address-level1" label="State or region (optional)" {...input("state")} />
      <TextInput autoComplete="postal-code" label="Postal code (optional)" {...input("postalCode")} />
      <TextInput autoComplete="country-name" label="Country" minLength={2} required {...input("country")} />
    </>
  );
}

export function TextInput({
  className,
  hint,
  label,
  onChange,
  ...input
}: {
  autoComplete?: string;
  className?: string;
  hint?: string;
  label: string;
  minLength?: number;
  onChange: (value: string) => void;
  required?: boolean;
  type?: "email" | "text";
  value: string;
}) {
  return (
    <Field className={className} hint={hint} label={label}>
      <input className="field" onChange={(event) => onChange(event.target.value)} {...input} />
    </Field>
  );
}
