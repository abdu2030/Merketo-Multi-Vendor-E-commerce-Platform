# Payouts

What each stall gets for its sales, and when. The code is in `apps/api/src/modules/payouts`.

## The fee

The marketplace keeps a part of what a thing sold for, and nothing of what a buyer pays for delivery. Administrators set it on the Fees page: a usual fee, and another one for single categories. Until someone changes it, the usual fee is 10%. The code is in `apps/api/src/modules/fees`.

- A category without its own fee has the one of the category that it is in, and in the end the usual one. So moving a category can change its fee.
- A thing gets the fee of its category at the moment that its order is made, which is right after the payment. The fee is saved with it, in `feeCents`, so changing it later never changes an older sale, a refund for it, or its payout.
- Each fee is between 0% and 50%, with at most two decimals. The table `fee_rates` holds hundredths of a percent.
- Nobody can undo what another administrator saved in the meantime, and every change is in the audit log (`FEES_UPDATED`).
- Sellers read the fees when they apply, when they choose a category for a product, and on their Payouts page. They don't get a message when a fee changes, so tell them first.

- The stall pays for its own discount codes: it gets what the buyer paid, less the fee.
- The marketplace pays for its own discount codes: the stall gets the same as without a code.
- Tax isn't the stall's money, so it is never in a payout.

## Every sale and refund is a line

`balance_lines` has one line for each stall in a paid order, and another one each time that the stall's part changes: when something is cancelled or money goes back, with the fee for it. Lines are never changed. The sum of the lines without a payout is what the marketplace still owes the stall. Orders from before payouts have no lines, and stay out of all this.

## When a stall gets its money

An order is ready 7 days after all of it reached the buyer. The stall itself says when that was, so a day before it could be there doesn't count. When nobody says that it arrived, the last day that it should have been there counts. From the day after that, the buyer can say that it [never came](returns.md), so they have about 6 days for that before the stall is paid. When it comes after all, the 7 days start again. It waits as long as something in it still has to be sent, or a return isn't settled. When the buyer says it later, the money comes off the next payout.

Every Friday (UTC) the API makes one payout for each stall with everything that is ready. It checks every hour, and there can only be one payout for a stall on a day, so running twice changes nothing. A stall gets none when:

- it hasn't said where to send the money
- an administrator suspended it
- the sum isn't above zero, because more went back than was sold

The money then waits. A stall that says where to send it, or that may sell again, gets the payout of the last Friday within the hour. A refund after a payout comes off the next one.

## Sending the money

The API doesn't move any money. An administrator sends it from the marketplace's bank, and then says so under **Payouts** in the marketplace menu. The page can't see that someone else is at the bank for the same payout right now, so agree on who sends them.

| Status | Meaning |
| --- | --- |
| `PENDING` | Somebody has to send it. |
| `PAID` | An administrator sent it, and the seller got an email. The payout remembers to which account. |
| `FAILED` | It couldn't be sent, or it came back. The seller got an email with the reason. It stays in the list until it is sent after all. |

## Where the money goes

A seller needs their password to change where their money goes, and gets an email each time. The seller only ever sees the last four digits. Administrators see the whole number, only while there is something to send, and a warning when it changed in the last 30 days. Old details are kept, so that every payout still shows where it went.
