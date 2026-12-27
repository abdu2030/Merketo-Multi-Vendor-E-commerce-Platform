# Returns

A buyer asks a stall to take something back. The stall answers, and the refund follows from that answer.

## What can come back

- Everything that was sent, for 30 days after it arrived (`RETURN_DAYS`). As long as the stall hasn't said that it arrived, those days haven't begun.
- One return holds things from one stall, with a reason, and with a note and up to 4 photos when the buyer adds them.
- A buyer can return some of the pieces of something. Each piece is asked for once, unless the buyer keeps it after all.
- Someone without an account does all of this from the link in their emails.

## What the buyer gets back

What they really paid for those pieces: after a discount, and with tax.

| Reason | Who pays to send it back | The first delivery |
| --- | --- | --- |
| Damaged, not what the page showed, or the wrong thing | The stall | Comes back too, when the buyer keeps nothing from that stall |
| It never arrived | Nobody, because there is nothing to send | Comes back too, when the buyer keeps nothing from that stall |
| It doesn't fit, or the buyer changed their mind | The buyer | Stays paid |

- For the delivery, the reason for the last thing they return counts. When they keep something after all, it stays paid.
- Two returns never promise the same money. When the stall gave some of it back before, the buyer sees what is left.

These rules follow the promise of 30 days in the build plan. Check them against the consumer law of the countries where the shop sells.

## From question to answer

| Status | Meaning | Next |
| --- | --- | --- |
| `ASKED` | The stall has 3 days to answer. | It says where to send it, gives the money back at once, or refuses with a reason. The buyer can still keep it. |
| `ACCEPTED` | The buyer has 14 days to send it (`SEND_DAYS`). | The buyer says so, with a tracking number when they have one, or keeps it after all. |
| `SENT` | It is on its way back. | The stall gives the money back when it has it, or refuses with a reason. |
| `REFUNDED` | The money went back. | |
| `REFUSED` | The stall said no. | The stall can still change its mind. |
| `WITHDRAWN` | The buyer keeps it. | They can ask again, up to 5 times. |

Everyone who changes a return waits for the others who change the same order, so nobody decides on something that just changed.

## When something never arrived

A buyer can say so in the same way (`NOT_ARRIVED`), and gets the money back without sending anything.

- For something on its way, they can do that from the day after it should have been there (`expectArrival`). That is the last day that the buyer was promised. A parcel that left some working days late may arrive that much later, and the order shows the new days. A stall that promised no days gets 14.
- For something that the stall marked as delivered, they can do it at once.
- The stall gives the money back, or says no and where it is. `ACCEPTED` and `SENT` don't happen here.
- When something arrives after all, the buyer says what (`POST …/arrived`), while they wait or we look at it, or up to 30 days after a no. We go on with what is still missing. When everything is there, the return is `WITHDRAWN`. When the stall has paid for the rest already, it is `REFUNDED`.
- Something that is there after all can't be missing again. From that day (`buyerGotItAt`), the buyer has 30 days to return it, because only they know when it really came.
- Until then, they can't return it for another reason.

## When they don't agree

An administrator looks at a return when:

- The stall said no, or gave back less than the page had promised, and the buyer asks for help. They can ask once.
- The stall didn't answer within 3 days (`ANSWER_DAYS`).
- It has been on its way back for 10 days, and the buyer has no money yet.

While they look at it, the stall can still give what is missing. The stall gets an email when the buyer asks for help. An administrator can give the same answers as the stall, and a stall can't undo what an administrator decided. Only when the buyer doesn't send it within those 14 days, the stall can say no after all. Both the buyer and the stall get an email about it.

The administrator sees everything on the page of the order: which days were promised and when it was sent, the photos, the stall's answer, what the buyer told us, and what the two wrote to each other about that order. The messages open with a button, and only while the return waits for an administrator. Every look is written in the audit log (`ADMIN_CHAT_READ`, with the `returnId`). Support staff can read them at the same time, and decide nothing. Messages about a product, from before the order, stay closed. The pages say so where a buyer asks for help, and where a seller answers.

## The money

The stall gives the money back in the same way as always ([refunds.md](refunds.md)), and says which return it is for (`endsReturn`), with what the page showed that the buyer still waits for (`missingCents`). When that has changed, because something turned up, nobody gets money and the API answers 409. The refund, the return and the stock change together, or not at all.

- Before the buyer sends it, a stall can give the money back and let them keep it.
- What came back goes in the shop again only when the stall says so (`restock`), and never while the buyer still has it.
- When a stall gives everything back without naming the return, the return ends too. A return where the buyer is still owed the delivery stays open.
- What is missing is worked out for each thing and for the delivery. Money for one thing never makes up for another.
- What a buyer returns can't go back to "Being packed" or an earlier step. A refund would then cancel it and put it in the shop a second time.
- The amount is the stall's choice, because something can come back used or broken.

## Photos

The browser makes photos smaller before it sends them, which also takes out where they were made. The API takes only the photo itself, never an address, and at most 40 for an order.
