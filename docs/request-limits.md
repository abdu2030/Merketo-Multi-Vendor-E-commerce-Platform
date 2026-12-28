# Request limits

The API refuses an internet address that asks for more than `RATE_LIMIT_MAX` things in `RATE_LIMIT_WINDOW_MS`. This keeps one person or program from making the shop slow for everyone. Redis holds the counts, so several copies of the API share them. Some actions have limits of their own as well: signing in, asking for emails, uploading photos, and paying without an account.

## Who is counted

- **A visitor's browser** counts under the visitor's own address. The API finds it by going back past the machines of Render and Cloudflare, listed in `apps/api/src/config/visitor-address.ts`. Whatever a visitor adds to that list themselves is ignored. If the API moves to another host, or puts another company's machines in front, check this file first.
- **A page made on the web server** counts for the visitor who opened it, if the API and the web server know the same `WEB_SERVER_KEY`. Without the key, the pages of all visitors count together under the few addresses of the web server.
- **A browser's question whether it may use the API** (a preflight) doesn't count.

## What a visit uses

Measured on 24 December 2026 with Chrome, including the pages made on the web server:

| Visit | Requests |
| --- | --- |
| One page | about 5 |
| A visitor looks at 10 pages | 51 |
| A visitor opens the shop, picks something and pays | 23 |
| Someone signs in, picks something and pays | 30 |
| A seller signs in and opens 4 pages | 28 |

## Proposal: 300 a minute

The limit is 120 today. One address can then open 24 pages a minute. That is enough for one person, but many people can share an address: a family, an office, or the customers of a mobile network. Cloudflare [writes](https://blog.cloudflare.com/detecting-cgn-to-reduce-collateral-damage/) that this is most common in Africa and South Asia.

With 300, the people behind one address can open 60 pages a minute together. A program that wants to do harm still gets no more than 5 requests a second, and an account is still locked after 5 wrong passwords. Higher values wait until we know how many visitors the server can handle.

This is a proposal. The value on the live service only changes when the owner decides so.

## Before the launch

1. Make one random text of at least 32 characters, and save it as `WEB_SERVER_KEY` on Render and on Vercel. Vercel needs a new deployment to use it. Never give it a name that starts with `NEXT_PUBLIC_`, because browsers can read those.
2. Set `RATE_LIMIT_MAX` in `render.yaml`.
3. Check that each visitor has their own count. Look at `X-RateLimit-Remaining` in the answers of `/api/health`, open a few pages of the shop on a phone that uses mobile data, and look again. The count may only go down by your own requests.
4. In the first weeks, look for status 429 in the API's log. It holds the address of each refused request.
