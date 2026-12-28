import { DiscountKind, Prisma, TaxRate } from "@prisma/client";
import { deliveryTotalOf } from "../delivery/delivery";
import { Country } from "../delivery/places";

/** What a buyer pays in tax, and the percentage it came from, in hundredths of a percent. */
export type AgreedTax = { basisPoints: number; cents: number };

type TaxedOrder = {
  items: { quantity: number; product: { priceCents: number } }[];
  deliveries: { priceCents: number }[];
  discount?: { cents: number; kind: DiscountKind };
};

/** Null when nobody has said that orders to this country are taxed. */
export async function findTaxRate(db: Prisma.TransactionClient, country: Country | null) {
  return country && db.taxRate.findUnique({ where: { country: country.code } });
}

/** Tax is for what someone really pays, so a discount makes it lower. Rounded once, for the whole order. */
export function workOutTax(rate: TaxRate | null, { deliveries, discount, items }: TaxedOrder): AgreedTax | undefined {
  if (!rate) {
    return undefined;
  }

  const isOffDelivery = discount?.kind === DiscountKind.FREE_DELIVERY;
  const itemsCents = items.reduce((total, { product, quantity }) => total + product.priceCents * quantity, 0) - (isOffDelivery ? 0 : (discount?.cents ?? 0));
  const deliveryCents = deliveryTotalOf(deliveries) - (isOffDelivery ? discount.cents : 0);

  return {
    basisPoints: rate.basisPoints,
    cents: Math.round(((itemsCents + (rate.onDelivery ? deliveryCents : 0)) * rate.basisPoints) / 10_000)
  };
}
