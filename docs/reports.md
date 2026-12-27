# Reports

What administrators read about how the marketplace does. So far, the API only keeps what these need.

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
