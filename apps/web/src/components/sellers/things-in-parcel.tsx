import type { ComponentProps } from "react";
import type { SellerOrderItem } from "@/lib/seller-orders";

/** Lets a seller choose what goes in a parcel, when the rest of the order goes separately. */
export function ThingsInParcel({
  className = "",
  control,
  items,
  legend,
  onChange,
  problem,
  problemId,
  things
}: {
  className?: string;
  /** What every box needs, such as the id of the problem below. */
  control?: ComponentProps<"input">;
  items: SellerOrderItem[];
  legend: string;
  onChange: (things: string[]) => void;
  problem?: string;
  problemId?: string;
  things: string[];
}) {
  return (
    <fieldset className={className}>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      {items.map(({ id, optionLabel, productTitle, quantity }) => (
        <label className="flex items-start gap-2.5 py-1.5" key={id}>
          <input
            {...control}
            checked={things.includes(id)}
            className="tick mt-[3px]"
            onChange={(event) => onChange(event.target.checked ? [...things, id] : things.filter((other) => other !== id))}
            type="checkbox"
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {productTitle}
            {optionLabel ? `, ${optionLabel}` : ""}
            {quantity > 1 ? ` × ${quantity}` : ""}
          </span>
        </label>
      ))}
      {problem ? (
        <p className="mt-1 text-sm text-tomato" id={problemId}>
          {problem}
        </p>
      ) : null}
    </fieldset>
  );
}
