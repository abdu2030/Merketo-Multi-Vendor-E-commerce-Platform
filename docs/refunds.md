# Cancelling and refunds

A refund changes the money, the stock and the order together, in one step in the database. Nobody can cancel something without the buyer getting their money back.

## Who can do what

- **A buyer** cancels everything that one stall hasn't sent yet. They get back what they paid for it, with the delivery when the stall has sent nothing at all. Someone without an account does this from the link in their emails.
- **A seller** gives back all or part of what the buyer paid their stall, at any time, with a reason that the buyer reads.
- **An administrator** can do the same for every stall.

## The amounts

`paidCents` on each item and delivery holds what the buyer really paid: after a discount, and with tax. Together they are the total of the order, to the cent. Nobody can give back more than that, or more than the payment.

- All the money for something that wasn't sent: it is **cancelled**, and goes back in the shop.
- All the money for something that was sent: it is **refunded**, and stays with the buyer. The stock doesn't change, unless it came back with a [return](returns.md) and the stall says that it can be sold again.
- A part of the money: the thing stays in the order.
- When nothing of a stall's part was sent and all of it is cancelled, the money for the delivery goes back too.

Someone who cancels a part of their order keeps the discount or the free delivery on the rest, also when the rest alone would be too little for it.

## Sending the money

The refund is saved before Stripe is asked, so an outage can delay the money but can't lose it.

| Status | Meaning |
| --- | --- |
| `OWED` | Decided. The API asks Stripe at once, and again every 10 minutes until it works. |
| `SENT` | Stripe has taken it. |
| `FAILED` | The buyer's bank refused it. An administrator sends it again, or pays the buyer another way and says so. |

Before another try, the API looks in Stripe for a refund with the same `refundId`, so a lost answer never pays someone twice. Refunds that failed, or that Stripe refused three times, are under **Orders, Refunds to check** in the marketplace menu. An administrator who has paid the buyer another way says so there, and the API stops trying.

## When there is no order

Someone can pay for an order that can't be made any more, for example because the last one was just sold. Then the checkout gives everything back, and tries again every 10 minutes until Stripe takes it. That is written down with the payment, because there is no order to keep it with: `refundReason` says why, and `refundRef` what Stripe calls the refund.

An administrator sees it under **Stuck payments** when Stripe hasn't taken it an hour after the checkout began, or when the bank refused it:

- **The bank refused it.** We don't try again by ourselves. The administrator pays the buyer another way, and says so there.
- **Stripe hasn't taken it.** The administrator can give it back on Stripe's own website, and we notice that within 10 minutes. But nobody tells us when the bank refuses that one later, so it needs another look in Stripe after a few days. Or the administrator pays the buyer another way, and says so there. That isn't possible during a try, or the buyer could get the money twice.

## News from the bank

Stripe can report days later that a bank refused the money. It does that with the events `refund.failed` and `refund.updated`, so the webhook has to include both. See [environment-setup.md](environment-setup.md).
