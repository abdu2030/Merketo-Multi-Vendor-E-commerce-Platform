# Release notes: v2.0.0

The whole shop is new: every page has a new design, and the name is now Velabro. Old accounts, products, orders and reviews stay.

## For shoppers

- Search and filters, categories with everything below them, and a page for every stall.
- Products with options such as size and color, sale prices, discount codes, saved things and an email when something is back in stock.
- Buying without an account. Delivery prices and tax show before paying.
- Orders with a parcel for each stall, tracking, cancelling, returns and refunds.
- Messages to stalls, and reviews with photos from people who bought the thing.
- Help pages, terms and privacy, and a way to close an account.

## For stalls

- A first page that says what to do today.
- Products with options and stock, sale prices, delivery prices, packing slips and a break.
- Payouts with the fee shown for every sale.

## For the team

- A work list, with disputes, reports, payouts, fees, tax and the home page.
- Support staff who can help without seeing everything.
- An email when something breaks, and the page "Problems".

## Before real money

- The shop only knows Stripe, which doesn't support businesses in Ethiopia.
- About, Terms and Privacy show yellow gaps until the owner fills in `apps/web/src/lib/business.ts`. The check in step 6 of the launch reports them.
- Someone who knows the law of Ethiopia should read Terms, Privacy and Returns.
- Nobody has tried a real payment, a real bank transfer, a screen reader or a real phone with it yet.

## Putting it live

[launch/README.md](launch/README.md) has the steps, and what to do when something goes wrong.
