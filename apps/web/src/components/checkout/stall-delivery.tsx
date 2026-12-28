import type { CartDelivery } from "@/lib/delivery";
import { formatDays, formatMoney } from "@/lib/format";

/** One stall's delivery, under the things it sends. A stall on a break can't say when it arrives. */
export function StallDelivery({
  className = "",
  delivery,
  isPaused = false,
  itemsCents,
  storeId
}: {
  className?: string;
  delivery: CartDelivery | null;
  isPaused?: boolean;
  itemsCents: number;
  storeId: string;
}) {
  const quote = delivery?.stalls.find((stall) => stall.storeId === storeId);

  if (!delivery || !quote) {
    return null;
  }

  const { arrivesFrom, arrivesTo, delivers, freeFromCents, priceCents } = quote;

  if (!delivers) {
    return <p className={`${className} font-semibold text-tomato`}>This stall doesn’t deliver to {delivery.country}.</p>;
  }

  const missingCents = priceCents && freeFromCents ? freeFromCents - itemsCents : 0;

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-4">
        <p>Delivery{arrivesFrom && arrivesTo && !isPaused ? `, arrives ${formatDays(arrivesFrom, arrivesTo, "short")}` : ""}</p>
        <p className="font-semibold">{priceCents ? formatMoney(priceCents, "USD") : "Free"}</p>
      </div>
      {missingCents > 0 ? <p className="text-muted">Spend {formatMoney(missingCents, "USD")} more here for free delivery.</p> : null}
    </div>
  );
}
