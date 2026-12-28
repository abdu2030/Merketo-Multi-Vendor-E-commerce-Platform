# Whole trips through the shop

Most tests look closely at one page, and put what that page needs in the database. `tests/browser/journeys.spec.ts` does the opposite: it goes the whole way from one page to the next, and clicks what people click. That finds what is missing between two pages that each work on their own.

## The trip

Somebody makes an account and applies for a stall. An administrator approves it. The seller adds a photo, delivery prices, an account for their money and a first product. Once that is approved, the stall opens.

## What isn't real

- **Emails** aren't sent. The test takes them from the queue, writes them with the code that the shop uses, opens them in the browser and presses their button. Whether that button leads to the right page, also for somebody who has to sign in first, is part of the test.
- **Photos** aren't uploaded to Cloudinary.

So a real email still has to be tried by hand before a launch.

## When you change something

- A new step that everybody has to take, such as a new thing on the checklist for sellers, goes into the trip that passes it.
- A new email that leads somewhere is opened with `openEmail()`.
- Details, wrong input and small screens belong in the test of that page.

Run only this with `npm run test:browser -- journeys`. It takes less than a minute. [DAY13_HARDENING.md](DAY13_HARDENING.md) says which database and Redis it needs.
