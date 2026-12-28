# Whole trips through the shop

Most tests look closely at one page, and put what that page needs in the database. `tests/browser/journeys.spec.ts` does the opposite: it goes the whole way, from the first page to the money, and clicks what people click. That finds what is missing between two pages that each work on their own.

## The trips

1. Somebody makes an account and applies for a stall. An administrator approves it. The seller adds a photo, delivery prices, an account for their money and a first product. Once that is approved, the stall opens.
2. A visitor finds the product, pays without an account, and follows the order from their email. The seller sends it with a tracking number.
3. An administrator sends the stall its money. What the buyer paid is exactly what the stall got and what we kept.
4. A buyer with an account gets money back for something that the stall can't send, and for something that they return. The stall is paid for the rest.
5. A visitor cancels from the link in their email. They get everything back, and nobody is owed anything.

Each trip goes on with the stall that the first one opened, so they run in this order. When one fails, the ones after it don't run.

## What isn't real

- **Emails** aren't sent. The test takes them from the queue, writes them with the code that the shop uses, opens them in the browser and presses their button. Whether that button leads to the right page, also for somebody who has to sign in first, is part of the test.
- **Stripe** is played by `tests/browser/start-api.cjs`. The test signs Stripe's message about the payment itself. Photos aren't uploaded to Cloudinary either.
- **Time.** `threeWeeksGoBy()` moves everything that the stall sold three weeks back, and then runs the job that adds up the payouts. Always go by whole weeks, because payouts are on Fridays.
- **The second product**, in the fourth trip, goes straight into the database. The first one went through the whole check already.

So a real payment, a real refund, a real email and a real bank transfer still have to be tried by hand before a launch.

## When you change something

- A new step that everybody has to take, such as a new thing on the checklist for sellers, goes into the trip that passes it.
- A new email that leads somewhere is opened with `openEmail()`, or with `openEmailAndSignIn()` when its page needs an account.
- Anything that changes who gets which money has to keep `moneyOf()` right.
- Details, wrong input and small screens belong in the test of that page.

Run only the trips with `npm run test:browser -- journeys`. They take about a minute and a half. [DAY13_HARDENING.md](DAY13_HARDENING.md) says which database and Redis they need.
