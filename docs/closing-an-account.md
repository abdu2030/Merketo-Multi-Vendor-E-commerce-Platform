# Closing an account

Someone who only buys closes their own account under "Your details". It takes their password, it works at once, and nobody can undo it. `close-account.service.ts` does it in one step: either everything below happens, or nothing does.

| | |
| --- | --- |
| **Deleted** | Name, email address, phone number, password, saved addresses, cart, saved things, followed stalls, notifications, emails they waited for about something that is sold out, an application for a stall, and every sign-in |
| **Stays without their name** | Orders, with where they were sent but no phone number. Payments, reviews with their photos, returns, and what they wrote to stalls |
| **What others read** | "A buyer" with a review or a message, and "Closed account" with an order |

They get one last email. After that we send nothing to them, also when something happens to an old order. The email address is free for a new account, which knows nothing about the old one. That also means that a discount code for "once per person" works again for them.

## Who can't

The page says why, and what to do first.

- Something they bought hasn't arrived. When the stall doesn't say that it did, we wait until 7 days after the last day that it should have come.
- A return isn't finished, or a refund is still on its way. After closing we couldn't reach them about their money.
- A payment page is open. It closes by itself after half an hour.
- They have a stall. See below.
- They are in the marketplace's team. An administrator takes them off it first.

## By hand

There is no button for these yet.

- **Someone with a stall.** Wait until every order has arrived, every return is finished and the last payout is sent. Then a programmer closes the account in the database. The stall's name stays with the orders of its buyers.
- **Someone who bought without an account.** Their name, email address and phone number are with their order.

## How we know that nothing is left

`tests/close-account.cjs` looks through every table of the database for the name, the email address, the phone number and the saved address of someone who has just left. A new table that keeps one of these makes the test fail only when the test puts something in it, so add it there too.

Two places are outside of the database. The list of emails that were sent (Redis) forgets them after a week, or after a month when the email couldn't be sent. Stripe keeps its own records of payments.
