# The work list for administrators

The front page for administrators lists every single thing that waits for a decision. Whoever has waited longest is at the top, whatever it is about, and each line leads straight to where someone decides.

## What is in it

| Kind | When it is in the list | It waits since |
| --- | --- | --- |
| Stall application | Nobody has answered it | They applied |
| Product | A stall sent it to us to check | The stall last changed it |
| Return, or missing parcel | The buyer asked us to decide, or the stall hasn't answered for 3 days, or the money isn't back 10 days after the buyer sent it. See [returns.md](returns.md) | The buyer asked us, asked the stall, or sent it |
| Reported review or conversation | Nobody has decided about the reports | The first report |
| Refund of an order | A bank refused it, or Stripe refused it three times. See [refunds.md](refunds.md) | Someone decided to give the money back |
| Stuck payment | Someone paid, their order couldn't be made, and the refund doesn't get to them | They paid |
| Payout that came back | An administrator noted that the bank sent it back | Its Friday |
| Payouts to send | They are ready. One line for each Friday, because someone sends them all at once | That Friday |

Each kind has its rule in one place, such as `stuckRefund` or `whyLookAtReturn()`. The list, the counts in the menu and the page of each kind all use that rule, so they agree. Only payouts are counted in two ways: the menu says how many stalls wait for money, and the front page counts a whole Friday as one decision. A new kind needs a finder in `admin-work.service.ts`, and a count in `admin-dashboard.service.ts`.

What breaks in the shop isn't in the list, because nobody waits for a decision about it. A line above the list leads to it. See [alerts.md](alerts.md).

`GET /admin/work` asks for the oldest of every kind and then sorts them together. It does that again for each page, so it stops after 50 pages of 20.
