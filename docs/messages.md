# Messages

A buyer and a stall write to each other about one product or one order. Both read it on their own pages, and get an email when something waits for them.

## Who can write to whom

- Someone with an account can ask a stall about anything it sells. Asking about the same product again goes on in the same conversation.
- A buyer can write to each stall in an order. Without an account, they use the link in their emails, and that link only opens what is about that order.
- A stall can write first about an order it has things in, and about nothing else. Nobody gets messages from stalls they never bought from.
- Nobody writes to their own stall.
- A stall on a break can still be written to. A stall that we closed can't, and its seller can't read or write. The buyer can still read what was written.

An order has one conversation for each stall in it, also when both sides start at the same moment.

## What a message can be

- 1 to 2,000 characters, without web or email addresses. That keeps payments on Velabro, and strangers' links out of our emails.
- At most 30 messages an hour from each side of a conversation, and 10 new questions about products a day from each person.

A stall sees a first name and one letter, such as "Sara K.". The whole name is with the order.

## Emails

The server looks every minute (`ChatMailer`). When messages have waited for 2 minutes, the other side gets one email with all of them, or the newest 5. So nobody gets an email about something they are reading on the page, and a few short messages in a row don't fill an inbox.

- There is no second email until they have read what the last one was about, or a day has passed.
- Someone who asked about a product only gets emails once they have confirmed their email address. Anyone can sign up with somebody else's, and would otherwise send them emails through a stall. An order already sent emails to its buyer, so there it doesn't matter.
- Messages older than 2 days don't send one any more, for a server that was away.
- Answers to these emails go nowhere, and the email says so.

`buyerEmailedAt` and `stallEmailedAt` keep the time of the last message that each side got an email about.

## Reports

Either side can report a conversation, with a reason and a note. It counts once for each side until an administrator decides.

**An administrator can't read a conversation that nobody reported, and support staff can't either.** The only exception is one about an order with a return that waits for us, and only until it is decided. See [returns.md](returns.md). The list shows what it is about and the reports. The ones that wait longest come first. Every look at the messages is written in the audit log (`ADMIN_CHAT_READ`).

| Decision | What happens |
| --- | --- |
| Keep it | Only the reports go. Nobody gets an email, and administrators can no longer read it. |
| Close it | Nobody can write in it any more. Both sides can still read it, and get an email with the reason. The seller of a stall that we closed too gets none. |
| Open it again | For one that was closed. Both sides can write again, and administrators can no longer read it. |

The reports go away with every decision. The audit log keeps their reasons, without the notes and the messages.

## How it is saved

- `Chat` belongs to a stall and a buyer, and to one order or one product. It keeps the name of the product, because a stall can delete it.
- `buyerWroteAt`, `stallWroteAt`, `buyerReadAt` and `stallReadAt` say whether something is unread. Reading goes up to the message that was on the page, so one that comes in at that moment stays unread.
- Messages, reports and decisions wait for each other in each conversation (`lockChat`), so the limits also hold for many at the same moment, and no report goes away unseen.

An open conversation asks for new messages every 20 seconds while it is on the screen. The lists, and the counts in the menus, are new when someone comes back to the window or goes to another page.
