# Reports

How the marketplace did in some days: the sales, the orders, the stalls that sold most, what people looked for without finding it, and how often someone came to the shop. Only administrators see them, on `/dashboard/admin/reports`. The code is in `apps/api/src/modules/reports`.

## What counts

- **Sales** are what stalls sold after discounts and refunds, without delivery and tax. It is the same sum as on the page of each seller, and as in their payouts (`keptBy()`). A discount that the marketplace pays for isn't taken off, because the stall gets that money. Orders from before there were payouts count too, without a fee. Those are not in any payout.
- **Orders** are those that somebody paid for and that aren't cancelled or refunded completely. The others are named apart. An order from three stalls is one order, and one for each of the three in the list of stalls.
- Money that goes back later comes off the day of the order, not the day that it went back. So last month's sales can still go down a little.
- The figures from before are for as many days, right before the chosen ones.
- Days begin and end where the administrator is. The browser sends its time zone. Searches are kept by the hour, so in the few places that are half an hour off, such as India, one can land on the day beside it.
- A report is for 366 days at most. The chart shows days for a month, weeks for up to 210 days, and months for longer.

Nothing is saved. Every report is added up from the orders at that moment, 500 orders at a time.

## Files

Each file has everything for the same days, also what doesn't fit on the page:

| File | One line for |
| --- | --- |
| `orders` | Each order that was paid, also when it was cancelled later |
| `stalls` | Each stall in those orders, also when all of its orders were cancelled |
| `days` | Each day, with its visits, orders and sales |
| `searches` | Each search without results, up to the 5,000 most common |

They have no names, email addresses or street addresses of buyers, because files get passed on. The country is in there.

Anyone can give a stall a name or type something in the search box, and spreadsheet programs run a cell that starts with `=`, `+`, `-` or `@` as a formula. So `csv.ts` puts a `'` in front of those. Amounts are in dollars.

Commas are between the cells. When Excel puts a whole line in one cell, open an empty sheet and choose Data, then From Text/CSV.

## Searches without results

The table `empty_searches` counts what people looked for in the whole shop without finding anything. It has the words, the hour and how often, and no account, address or anything else about who it was.

- Only the shop's own search page counts, on its first page and without filters. With a filter it may be the filter that hides everything.
- It doesn't count when the shop found something after correcting the spelling, or while somebody is still typing.
- Words with an `@`, seven digits or more, or over 80 signs aren't kept, because they may be somebody's email address or phone number. A name that someone types is kept, like any other words.
- What only a stall on a break sells isn't found, so it counts as well.
- An hour has room for 100 different searches, so the list can't grow endlessly. Searches that are already in it still count. A program that makes up words can use up that room, and then new ones of real people don't count until the next hour.
- They are removed after 400 days.
- When counting goes wrong, the shopper still gets their page.

Every visit to that page counts. Someone who opens the same search again counts twice.

## Visits

How often someone came to the shop, and the ten sites that sent most of them. See [alerts.md](alerts.md#visits) for what counts and what we keep.
