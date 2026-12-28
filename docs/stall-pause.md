# When a stall takes a break

A seller can close the stall for a while under **Today** or **Stall settings**. They can say on which day it opens again, or leave that out and open it themselves.

Two columns of `stores` hold it: `pausedAt` and `reopensOn`. The stall is closed while `pausedAt` is set and the day hasn't started yet. Days start at midnight UTC, like the days that we promise buyers. So the stall opens by itself, without a job that has to run. The rule is in one file, `stalls/stall-pause.ts`, once for the code and once for the database. Keep the two the same.

This is not the same as a suspended stall. An administrator suspends a stall with its `status`, and then nobody can open its pages.

## What a closed stall still does

- Its page and the pages of its products stay open, and say when it opens again. Search engines keep them too, marked as out of stock.
- What someone saved or put in the cart stays there.
- Someone who was already on the payment page can still pay, and gets the order. The seller has to send it, like every order from before the break. Someone who goes back to the shop and starts to pay again can't.
- Returns, refunds, reviews and payouts go on.

## What stops

- Nobody can put its products in the cart, take more of them, buy them again or start paying for them. The API refuses it in `cart.service.ts` and `checkout.service.ts`, whatever a page shows.
- Its products are not in search, categories, filters or on the home page. On the home page, the newest other stall takes its place.
- Emails that something is back in stock wait until the stall opens.

Use `buildOnSaleWhere()` for a list of things to buy, and `buildPublicVisibilityWhere()` for what may be seen.
