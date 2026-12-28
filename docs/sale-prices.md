# Sale prices

A seller can lower the price of a product for a while. The shop shows the old price next to the new one, how much is off
and the last day.

On this site "on sale" used to mean that something can be bought. So a lower price is always called a **sale price**, and
the pages for sellers say that something is **in the shop**.

## How a sale works

- It has one lower price, a last day, and a first day if it doesn't start right away. Days are days in UTC, like the days
  that we promise buyers.
- It starts and ends by the clock. No job has to run for it.
- For a product with options, the seller lowers the price of the cheapest choice. The same amount comes off every choice.
- What a shopper sees is what they pay: lists, search, the cart, discount codes, free delivery from an amount, tax, the
  payment page and our fee all use the price of that moment. An order keeps its price when the sale ends.
- A seller can change the price and the last day of a sale that goes on, and end it at any moment. One that still has to
  start can move, or be cancelled.

## The old price is a real one

An old price that nobody paid is a lie, so the server decides whether it can be shown. The number of days is
`OLD_PRICE_DAYS` in `apps/api/src/modules/sale-prices/sale-price.ts`.

For the 30 days before a sale starts:

- the product was in the shop;
- nobody could pay less than the old price. Every new price is kept in `price_changes`;
- it had no other sale.

If not, the seller reads why, and on which day the sale can start.

**Days out of the shop don't count**, because nobody saw the price then. When an administrator puts a product back, every
day that counts moves along (`enterShop` in `price-history.ts`): a price that was raised while it was away starts today,
and a sale that is planned may start some days later. When that would be after its last day, the sale is gone. A sale that
had started before the product left just goes on.

And also:

- A sale lasts 30 days at most, and takes off at least 1%.
- The usual price can't change while a sale goes on or is planned. A new choice can be added if it isn't the cheapest.
- A choice that costs more than the cheapest, and that is new or was raised in those 30 days, is part of the sale but shows
  no old price. That is why its price can still be put right during a sale.
- The part that is off is rounded down: $15.10 instead of $20.00 is "24% off".

What this doesn't do:

- Days on which a product was sold out, or its stall was on a break, do count: its page and its price were there to see.
- A discount code doesn't count as a lower price. The shop doesn't show codes with a price.
- Prices from before this was built are unknown. So what was in the shop then counts from the last time it was changed.

## Where things are

| What | Where |
| --- | --- |
| The rules | `apps/api/src/modules/sale-prices/sale-price.ts` |
| What is kept to know the old price | `apps/api/src/modules/sale-prices/price-history.ts` |
| Setting and ending a sale | `apps/api/src/modules/sale-prices/sale-prices.service.ts` |
| The seller's page | `/dashboard/seller/sale-prices` |
| Everything with a sale price | `/products?sale=true` |
| Tests | `tests/sale-prices.cjs`, `tests/checkout-payments.cjs`, `tests/browser/sale-prices.spec.ts` |

The menu of the shop only has "Sale" while something in it can be bought for less.
