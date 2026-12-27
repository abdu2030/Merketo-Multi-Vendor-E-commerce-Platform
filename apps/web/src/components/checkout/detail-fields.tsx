import type { DetailName, DetailsForm } from "@/components/checkout/details";
import { CountryOptions } from "@/components/shop/country-options";
import { Field } from "@/components/ui/field";

/** One thing to type, with anything that is wrong with it right below. */
export function DetailInput({
  className,
  form,
  hint,
  label,
  name,
  ...input
}: {
  autoComplete?: string;
  className?: string;
  form: DetailsForm;
  hint?: string;
  label: string;
  name: DetailName;
  required?: boolean;
  type?: "email" | "tel" | "text";
}) {
  return (
    <Field className={className} hint={hint} label={label} problem={form.problems[name]} problemId={`${name}-problem`}>
      <input className="field" {...controlProps(form, name)} {...input} />
    </Field>
  );
}

export function PhoneInput({ form }: { form: DetailsForm }) {
  return (
    <DetailInput
      autoComplete="tel"
      form={form}
      hint="The stalls give it to the courier, in case they can’t find you."
      label="Phone for the courier (optional)"
      name="phone"
      type="tel"
    />
  );
}

/** The children come first, beside the country. */
export function AddressFields({ children, form, hasPhone = false }: { children: React.ReactNode; form: DetailsForm; hasPhone?: boolean }) {
  return (
    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      {children}
      <Field label="Country" problem={form.problems.country} problemId="country-problem">
        <select autoComplete="country" className="field" required {...controlProps(form, "country")}>
          {form.details.country ? null : <option value="">Choose a country</option>}
          <CountryOptions />
        </select>
      </Field>
      <DetailInput autoComplete="address-line1" className="sm:col-span-2" form={form} label="Address" name="line1" required />
      <DetailInput autoComplete="address-line2" className="sm:col-span-2" form={form} label="Flat, floor or building (optional)" name="line2" />
      <DetailInput autoComplete="address-level2" form={form} label="City" name="city" required />
      <DetailInput autoComplete="postal-code" form={form} label="Postal code (optional)" name="postalCode" />
      <DetailInput autoComplete="address-level1" form={form} label="State or region (optional)" name="state" />
      {hasPhone ? <PhoneInput form={form} /> : null}
    </div>
  );
}

function controlProps({ change, details, problems }: DetailsForm, name: DetailName) {
  return {
    "aria-describedby": problems[name] ? `${name}-problem` : undefined,
    "aria-invalid": Boolean(problems[name]),
    name,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => change(name, event.target.value),
    value: details[name]
  };
}
