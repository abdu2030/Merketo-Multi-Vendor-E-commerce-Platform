import { formatMoney } from "@/lib/format";
import type { Reduced } from "@/lib/sale-prices";

/** What something costs, and during a sale also what it cost before. `isFrom` is for a product whose choices don't all cost the same. */
export function Price({ className = "font-semibold", currency, isFrom = false, oldPriceCents, priceCents }: Pick<Reduced, "oldPriceCents" | "priceCents"> & { className?: string; currency: string; isFrom?: boolean }) {
  return (
    <>
      <span className={className}>{`${isFrom ? "From " : ""}${formatMoney(priceCents, currency)}`}</span>
      {oldPriceCents ? (
        <>
          {" "}
          <s className="font-sans text-base font-normal tracking-normal text-muted">
            <span className="sr-only">Before the sale: </span>
            {formatMoney(oldPriceCents, currency)}
          </s>
        </>
      ) : null}
    </>
  );
}
