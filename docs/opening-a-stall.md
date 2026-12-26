# Opening a stall

When we accept an application, the seller gets a stall that shoppers can't see yet. It opens by itself as soon as it has:

1. a photo,
2. delivery prices for at least one place,
3. an account to send the money to, and
4. a product that we have approved.

Until then, the front page of the stall is this list with what is left, and the other seller pages lead back to it. Once the stall opens, the seller gets an email, because the last thing can be our check of a product.

## How it works

`openedAt` in `stores` is the moment when it opened, and empty before that. `openStallWhere` in `products.service.ts` leaves out stalls without it, so it covers search, categories, the stall's own page, following, messages and the sitemap. The cart and the checkout check it too.

`StallOpeningService.change()` wraps each of the four changes. In the same transaction, it looks whether anything is still missing, and opens the stall if not. Use it for every new way to change one of the four, or a stall can have everything and stay closed. What a stall needs is in `stalls/stall-setup.ts`.

Two last steps can happen at the same moment. So a change waits for another one to the same stall, and, while the stall is closed, for a product that the seller is changing.

Prices count from the day the stall opens. A product that we approved before that enters the shop on that day, because nobody could pay its price sooner. See [sale-prices.md](sale-prices.md).

## A stall doesn't close again

Taking away the photo, the prices or the last product changes nothing about `openedAt`. A seller who needs a rest can [pause the stall](stall-pause.md), and an administrator can suspend it.

Stalls from before this list stay open when something of theirs has been in the shop or was sold. The others get the list, because shoppers couldn't find them anyway.
