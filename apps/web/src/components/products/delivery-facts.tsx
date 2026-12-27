import { DeliverTo } from "@/components/shop/deliver-to";
import { Truck } from "@/components/ui/icons";
import type { DeliveryQuote } from "@/lib/delivery";
import { formatDays, formatMoney } from "@/lib/format";
import { placeName } from "@/lib/places";

/** What delivery costs and when it arrives, known before anything is in the cart. */
export function DeliveryFacts({ country, currency, delivery, stall }: { country: string; currency: string; delivery: DeliveryQuote; stall: string }) {
  const { arrivesFrom, arrivesTo, delivers, freeFromCents, priceCents } = delivery;

  return (
    <div className="flex gap-3">
      <Truck size={24} />
      <div className="min-w-0">
        <p className="font-semibold">
          {!delivers
            ? `${stall} doesn’t deliver to ${placeName(country)}`
            : arrivesFrom && arrivesTo
              ? `Arrives ${formatDays(arrivesFrom, arrivesTo)}`
              : "Free delivery"}
        </p>
        <p className="text-sm text-muted">
          {!delivers
            ? "Sending it to someone somewhere else? Choose their country."
            : arrivesTo
              ? `${priceCents ? `${formatMoney(priceCents, currency)} delivery` : "Free delivery"} from ${stall}.${
                  priceCents && freeFromCents ? ` Free when you spend ${formatMoney(freeFromCents, currency)} there.` : ""
                }`
              : `${stall} packs and sends your parcel.`}
        </p>
        <p className="text-sm">
          Deliver to <DeliverTo className="py-1.5" country={country} name={placeName(country)} />
        </p>
      </div>
    </div>
  );
}
