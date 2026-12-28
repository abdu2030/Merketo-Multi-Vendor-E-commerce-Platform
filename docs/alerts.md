# Alerts and visits

When something breaks, or money doesn't get where it should, the administrators get an email. They don't have to hear it from a customer. The shop also counts how often people come. All of this is our own code and stays in our own database: there is no outside service, no cookie and no tracker.

## When something goes wrong

Every mistake becomes a line on `/dashboard/admin/problems`. The menu and the front page for administrators say how many there are.

| Kind | What it is | How we hear of it |
| --- | --- | --- |
| `REQUEST` | The API couldn't do what someone asked | Every mistake that ends in an answer of 500 or more |
| `BACKGROUND` | Something the shop does by itself, such as sending emails, refunds or payouts | Everything the API writes to its log with `logger.error()`. That includes Redis when it doesn't answer, a wrong `CORS_ORIGIN`, and why the API stopped when nobody caught a mistake |
| `PAGE` | A page couldn't be made, or broke while someone used it | The web server (`instrumentation.ts`) and the browser (`error.tsx`, `watch-page.tsx`) tell the API |

New code doesn't have to do anything for this. Use `logger.error()` when a person should look at it, and `logger.warn()` when not.

- The same mistake is one line, with how often it happened and when it was first and last. Numbers in the text don't make it a different one. A browser or web server tells about the same broken page once in 10 minutes, so that number is lower than how often it really broke.
- **It's solved** takes the line away. When it happens again, it comes back as a new one. What doesn't happen for 30 days goes away by itself.
- `PAYMENT_VERIFICATION_FAILURE` with `invalid_signature` most likely means that `STRIPE_WEBHOOK_SECRET` isn't the one that Stripe uses. Look in Stripe first, because it lists the messages that we refused, and anyone can send us one that looks like Stripe's. If the secret is wrong, orders are made about half an hour late, when we ask Stripe ourselves.
- What strangers do wrong isn't in there, such as an address with broken signs or a body that is too large. Those get an answer in the 400s.
- A page that broke because a connection was gone for a moment isn't in there either, because nobody can repair that.

### What we keep

What went wrong and where in our code, and not who it happened to. Email addresses, ids, IP addresses, phone numbers, other long numbers and the end of web addresses are taken out before anything is saved (`leaveOutWho()`). It can't recognise a name, so don't write one in an error message. A page is kept by its pattern, such as `/orders/[key]`.

Anyone can tell the API that a page broke, because anyone can have one that did. So each address can do that 30 times an hour. There is room for 50 different ones, and for 300 of each other kind. When it is full, the one that hasn't happened for longest makes room. Made-up ones can't push out the other kinds. The email only says how often pages didn't work, and nothing that a stranger can write.

## Which emails there are

`alert-mailer.service.ts` looks every minute. It sends the emails itself, because the queue for other emails can be what went wrong. Every administrator gets them.

| Email | When | How often |
| --- | --- | --- |
| Money that a buyer can't get back | A bank refused a refund, or Stripe didn't take it: the same rules as the [work list](admin-work-list.md) | Once for each, and again every week while it waits, or when the bank refuses the next try |
| A payment that didn't arrive | The buyer chose a way to pay that takes a few days, and their bank refused it later | Once |
| Something went wrong | There is a new line on the page about problems | The first within a minute, and then one email an hour at most. One that still happens a day later is told again |
| The shop can't reach its database | It didn't answer for 3 minutes | Once, from each API server, and again after a day |

A card that is refused on the payment page isn't in there. The buyer sees it at once and can try another one.

When an email doesn't get out, we try again after 10 minutes. Without `GMAIL_USER` and `GMAIL_APP_PASSWORD` there are no emails, and the page still shows everything.

### What we can't tell

When the API itself is away, or can't start, nobody is there to send the email. Only something outside the shop can notice that. The free plan of Render also [stops the API after 15 minutes without visitors](speed.md), and then nothing looks until the next one comes. There are free services that open `/api/health` every few minutes and email you when it doesn't answer. Whether to use one is up to the owner.

## Visits

The table `visits` counts how often someone came to the shop in each hour, and the site that sent them, such as `google.com`. Administrators see it in the [reports](reports.md).

- **A visit** is someone who comes from another site, an app, a bookmark or by typing the address. Looking around, a reload, the back button and coming back from the payment page belong to the same visit. Someone who comes again later counts again, because we don't know that it is the same person.
- **Not counted:** administrators and support staff, someone who starts on the pages under `/dashboard`, programs that say that they are one, someone whose sign-in we can't check, and browsers that ask not to be followed (Do Not Track and Global Privacy Control).
- **We keep** the hour, the site and the number. Nothing is stored in the browser. The API sees the visitor's IP address, as with any request, and doesn't keep it with the visit.
- A browser only tells which site someone came from, and many apps tell nothing. Those are "Straight to us".
- An hour has room for 100 different sites. Others count as "Straight to us".
- Visits are removed after 400 days.

The numbers are a good guide, not an exact count: some people block it, and someone who wants to can add visits.
