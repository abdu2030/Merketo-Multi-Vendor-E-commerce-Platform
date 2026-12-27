# Support staff

Someone who helps buyers can have an account that looks things up, without being an administrator (`Role.SUPPORT`).

## What they can do

| They see | How |
| --- | --- |
| Every order | `GET /admin/orders` and `GET /admin/orders/:id`, as an administrator sees it, but without the payment company's number and without anything to decide |
| Conversations that someone reported, and closed ones | `GET /admin/chats` and `GET /admin/chats/:chatId` |
| What a buyer and a stall wrote about an order, while a return waits for us | `GET /admin/returns/:returnId/messages` |

They follow the same privacy rules as administrators, and every look at messages is written in the audit log (`ADMIN_CHAT_READ`). See [messages.md](messages.md) and [returns.md](returns.md).

Everything else is for administrators: giving money back, answering returns, closing conversations, payouts, sales, products, stalls and the team itself. `support-access.spec.ts` goes through the roles of every route and fails when support staff can use another one, or when a route that names a role doesn't check it.

## Joining and leaving

An administrator does this on the page "Team" (`/dashboard/admin/team`). Someone can join when they:

- have an account as a buyer,
- have confirmed their email address, because their codes go there,
- have no stall, and never had one. A seller would see what other stalls sell, and to whom. For the same reason, support staff can't apply for a stall.

Joining and leaving signs them out everywhere, and is written in the audit log (`SUPPORT_ROLE_GIVEN`, `SUPPORT_ROLE_TAKEN`). An access token still says for some minutes what someone was, so `RolesGuard` looks in the database at every request of support staff. Whoever leaves is out at once, and keeps their account as a buyer.

Administrators show up on the page too, but are set up on the server. See [DAY13_HARDENING.md](DAY13_HARDENING.md).

## Signing in

Support staff see the names and addresses of every buyer, so a password isn't enough. After the right password, the API sends a code of 6 digits to their email address.

- It works once, for 10 minutes. A new code replaces the old one.
- Five wrong codes or passwords close the sign-in for 15 minutes, also when they come at the same moment.
- At most 3 codes in 15 minutes. After that, the newest one still works. Signing in and choosing a new password start the count again.
- The database only keeps a hash of the code.
- A session that began without a code can't be renewed as support staff. That matters for someone who signs in at the moment they join.

Whoever controls their mailbox can get in, because the code and the link to choose a new password both go there. Without working email, support staff can't sign in.
