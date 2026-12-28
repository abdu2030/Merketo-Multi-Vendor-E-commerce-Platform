# API Documentation

Base URL:

```text
Production: https://YOUR_RENDER_SERVICE.onrender.com/api
Local: http://localhost:5000/api
```

Protected routes require:

```http
Authorization: Bearer <accessToken>
```

Responses use this shape:

```json
{
  "success": true,
  "data": {},
  "path": "/api/...",
  "timestamp": "2026-07-11T00:00:00.000Z"
}
```

Errors use:

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation message",
  "error": "Bad Request",
  "path": "/api/...",
  "timestamp": "2026-07-11T00:00:00.000Z"
}
```

## Health

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | No | API health check |
| POST | `/problems` | No | A page broke: its pattern as `page`, such as `/products/[slug]`, and a `message`. See [alerts.md](alerts.md) |
| POST | `/visits` | No | Someone came to the shop, with the site they came `from` |

## Auth

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/register` | No | Register buyer account |
| POST | `/auth/login` | No | Login. Administrators also need the code from their app (`otp`), and support staff the one that we email when it is missing |
| POST | `/auth/refresh` | No | Rotate refresh token |
| POST | `/auth/logout` | No | Revoke refresh token |
| GET | `/auth/me` | Yes | Current authenticated user |

### Register

```json
{
  "fullName": "Buyer User",
  "email": "buyer@example.com",
  "password": "password123",
  "phone": "+15550101010"
}
```

### Login

```json
{
  "email": "buyer@example.com",
  "password": "password123"
}
```

## Users

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/users/profile` | Yes | Buyer/seller/admin profile |
| PUT | `/users/profile` | Yes | Change name and phone number; without a phone number, the old one goes away |
| POST | `/users/profile/close` | Yes | Close the account for good. Needs the password. Refused (409) while something is still open, for a seller, and for the team |
| GET | `/users/addresses` | Yes | List addresses |
| POST | `/users/addresses` | Yes | Create address |
| PUT | `/users/addresses/:addressId` | Yes | Change a whole address, with the same body as a new one |
| DELETE | `/users/addresses/:addressId` | Yes | Delete an address. The newest one left becomes the default if this was it |
| PATCH | `/users/addresses/:addressId/default` | Yes | Set default address |

### Create address

```json
{
  "label": "Home",
  "line1": "100 Market Street",
  "city": "New York",
  "state": "NY",
  "country": "US",
  "postalCode": "10001",
  "phone": "+1 555 0100",
  "isDefault": true
}
```

`phone` is for the courier, and can be left out. The stalls in an order see the address and the number that it was paid with.

## Seller Applications

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/seller-applications` | Buyer | Submit seller application |
| GET | `/seller-applications/me` | Buyer/seller | Current user's latest application |

```json
{
  "storeName": "Demo Store",
  "storeDescription": "A production QA seller storefront.",
  "phone": "+15550101010",
  "address": "100 Seller Street",
  "businessDocument": "https://example.com/document.pdf"
}
```

## Seller Dashboard and Products

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/seller/dashboard` | Seller | The stall, and how many orders, returns and unread messages wait for the seller. For a new stall, `setup` says what it has of everything it needs before it can open. See [opening-a-stall.md](opening-a-stall.md) |
| GET | `/seller/today` | Seller | Orders to send by due day, sales of the last 14 days, the rating and what is running low. `timeZone`, such as `Africa/Addis_Ababa`, says when the seller's days begin |
| GET | `/seller/store/settings` | Seller | Store settings |
| PATCH | `/seller/store/settings` | Seller | Update store settings, such as the texts and `awningColor` |
| PUT | `/seller/store/pause` | Seller | Close the stall for a while. With `reopensOn`, a day such as `2027-01-10`, it opens again by itself. See [stall-pause.md](stall-pause.md) |
| DELETE | `/seller/store/pause` | Seller | Open it again now |
| GET | `/seller/store/sale-prices` | Seller | What is in the shop, each with its sale and the first day that a sale can start. See [sale-prices.md](sale-prices.md) |
| PUT | `/seller/store/sale-prices/:productId` | Seller | Set or change a sale: `priceCents`, `endsOn` and, to start later, `startsOn` |
| DELETE | `/seller/store/sale-prices/:productId` | Seller | End a sale now, or cancel one that is planned |
| GET | `/seller/store/delivery` | Seller | Delivery prices and the days needed to send an order |
| PUT | `/seller/store/delivery` | Seller | Replace all of them |
| GET | `/seller/products` | Seller | List seller products |
| GET | `/seller/products/stock` | Seller | How many are left of everything that isn't archived, with each option |
| PATCH | `/seller/products/stock` | Seller | New numbers for up to 500 things at once. All of them are saved, or none |
| GET | `/seller/products/:id` | Seller | Product detail, and why it was turned down |
| POST | `/seller/products/drafts` | Seller | Start a draft with a name and a category. The same request again gives the same draft |
| POST | `/seller/products` | Seller | Create product |
| PATCH | `/seller/products/:id` | Seller | Update product |
| PATCH | `/seller/products/:id/archive` | Seller | Archive product |
| DELETE | `/seller/products/:id` | Seller | Delete a product for good. 409 while it is in the shop, waits for review or is being paid for, and once someone has bought it |

### Create product

```json
{
  "categoryId": "category_id",
  "title": "Demo Product",
  "description": "A product description with enough detail for validation.",
  "priceCents": 1999,
  "currency": "USD",
  "stockQuantity": 10,
  "status": "PENDING_REVIEW",
  "tags": ["demo", "qa"]
}
```

### Update product

Send only what changes. A draft can be unfinished. Before it goes to review it needs a name of 3 characters, a description of 20, a price and a photo.

- An approved product goes back to review by itself when its words, category, web address or photos are new. A new price, new stock, another order of photos and fewer words keep it on sale.
- `photoOrder` lists the ids of the photos in order, and `removedPhotoIds` the ones to take away. A photo in neither list stays, after the others.
- `stockSeen` says how many there were when the seller typed `stockQuantity`, for the product or for each variant. If some have been sold since, the answer is 409 and nothing is saved. When options are added or removed, the product's own `stockSeen` is about all of its variants together.
- `statusSeen` says what the product's status was when the seller's page was opened. If it has another one by now, the answer is 409 and nothing is saved. Uploading a photo takes it too.

### Change stock

```json
{
  "changes": [
    { "productId": "product_id", "seen": 4, "stockQuantity": 20 },
    { "productId": "other_product_id", "variantId": "variant_id", "seen": 0, "stockQuantity": 6 }
  ]
}
```

The answer is 409 when `seen` is not what is in stock now, unless the number is right already.

## Uploads

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/seller/uploads/store/logo` | Seller | Upload store logo |
| POST | `/seller/uploads/store/banner` | Seller | Upload store banner |
| POST | `/seller/uploads/products/:productId/images` | Seller | Upload product image |

## Catalog

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/categories` | No | Public categories. `hasSale` says whether something in it costs less than usual now |
| GET | `/categories/tree` | No | Public category tree |
| GET | `/fees` | No | What the marketplace keeps of a sale, in hundredths of a percent: the usual fee, the categories with another one, and `byCategory` for every category where it differs |
| GET | `/products` | No | Public product list. `?deliverTo=ET&arrivesWithin=7` keeps what gets to that country in 7 days (3, 7, 14 or 30) |
| GET | `/products/:slug` | No | Public product detail. `?deliverTo=ET` adds the cost and dates of delivery to that country |
| GET | `/products?colours=Blue&sizes=42&stalls=fern-clay` | No | Repeat a filter for more than one. `withChoices=true` also lists what there is to choose. `sale=true` keeps what costs less than usual now |
| GET | `/search/suggestions?q=` | No | Products, stalls and categories for a half-typed search |
| GET | `/home` | No | The published home page, or null while nothing is published |
| GET | `/home/collections/:slug` | No | One published collection with all its products |

## Cart and Checkout

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/cart` | Buyer or visitor | Current cart |
| GET | `/cart/summary` | Buyer or visitor | Cart totals |
| GET | `/cart/delivery?deliverTo=ET` | Buyer or visitor | What each stall charges to deliver its part to a country, and when it arrives |
| GET | `/cart/count` | Buyer or visitor | Cart item count |
| POST | `/cart/items` | Buyer or visitor | Add item |
| POST | `/cart/again` | Buyer or visitor | Put an order's things in the cart again |
| PATCH | `/cart/items/:itemId` | Buyer or visitor | Update quantity |
| DELETE | `/cart/items/:itemId` | Buyer or visitor | Remove item |
| DELETE | `/cart` | Buyer or visitor | Clear cart |
| POST | `/cart/merge` | Buyer | Move the visitor's cart from `X-Cart-Key` into the account's cart |
| POST | `/checkout/sessions` | Buyer | Create Stripe Checkout session. With `expected` (`totalCents`, `arrivals`), it answers 409 when the total or a delivery date isn’t what the page showed |
| POST | `/checkout/visitor-sessions` | Visitor | Create Stripe Checkout session with an email, a name and an address |
| GET | `/checkout/sessions/:sessionId` | Buyer or visitor | How a payment ended |

`POST /cart/again` takes `orderId` from someone who is signed in, or `linkKey` from a visitor's link. It fills the cart up to what the order had, so doing it twice changes nothing. `missing` lists what isn't there, or not as many of it, by `itemId`: `GONE`, `SOLD_OUT`, `FEWER` with how many are `available`, `CHOICE` when the product has options now, or `PAUSED` when its stall is on a break.

A visitor's cart has a key. `POST /cart/items` and `POST /cart/again` return it as `visitorKey` when they start a new cart, and only then.
Send it in the `X-Cart-Key` header from then on. A request with a sign-in always uses the account's cart.

### Add cart item

```json
{
  "productId": "product_id",
  "quantity": 1
}
```

### Create checkout session

```json
{
  "addressId": "address_id"
}
```

## Stripe Webhook

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/checkout/webhooks/stripe` | Stripe signature | Stripe webhook receiver |

Configure this URL in Stripe:

```text
https://YOUR_RENDER_SERVICE.onrender.com/api/checkout/webhooks/stripe
```

Opening this URL in a browser returns 404 because browser requests use GET. Stripe must send POST requests with the signature header.

## Orders

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/orders` | Buyer | Buyer orders |
| GET | `/orders/:id` | Buyer | Buyer order detail |
| POST | `/orders/:id/cancel` | Buyer | Cancel what one stall (`storeId`) hasn't sent. Answers 409 when `amountCents` isn't what the buyer gets back, or when it is too late |
| GET | `/visitor-orders/:linkKey` | Whoever has the link | Order that was paid for without an account |
| POST | `/visitor-orders/:linkKey/cancel` | Whoever has the link | The same, without an account |
| POST | `/orders/:orderId/returns/photos` | Buyer | Add a photo (`file`, as a data address) to use in a return |
| POST | `/orders/:orderId/returns` | Buyer | Ask one stall (`storeId`) to take things back. Answers 409 when `amountCents` isn't what the buyer would get back, or when it is too late. With the reason `NOT_ARRIVED`, it says that they never came. See [returns.md](returns.md) |
| POST | `/orders/:orderId/returns/:returnId/sent` | Buyer | It is on its way back, with or without a courier and a number. Again corrects those |
| POST | `/orders/:orderId/returns/:returnId/withdraw` | Buyer | Keep it after all, before it is sent |
| POST | `/orders/:orderId/returns/:returnId/arrived` | Buyer | Some of what never came (`items`, with how many) is here after all. Answers 409 when that isn't in the return's `mayStillCome` |
| POST | `/orders/:orderId/returns/:returnId/help` | Buyer | Ask an administrator to look at it, once, after the stall said no or gave back less than promised |
| POST | `/visitor-orders/:linkKey/returns`, and the others | Whoever has the link | The same six, without an account |
| POST | `/visitor-orders/links` | Anyone | Email someone the links to what they bought without an account. The answer never says whether there are any |
| GET | `/seller/orders` | Seller | Seller order items |
| GET | `/seller/orders/:itemId` | Seller | Seller order item detail |
| PATCH | `/seller/orders/:orderId/parcel` | Seller | Say how far some things of one order are, with their courier and tracking number. Everything in `itemIds` moves together or not at all. Answers 409 when something in it was cancelled or refunded. See [parcels.md](parcels.md) |
| GET | `/seller/returns` | Seller | What waits for someone, the oldest first, and then the last 50 that ended |
| POST | `/seller/returns/:returnId/answer` | Seller | `SEND_BACK` with an address, or `REFUSE` with a reason. Answers 409 when the return isn't at the given `status` any more |
| POST | `/seller/orders/:orderId/refunds` | Seller | Give back all or part of what the buyer paid this stall. Answers 409 when `leftCents` isn't what is left to give back, or an item isn't at the given `status` any more. With `endsReturn`, it also ends that return. See [refunds.md](refunds.md) |

## Reviews

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/products/:productId/reviews` | No | Reviews of a product, the newest first, 6 on a `page`, and how it fits most people |
| POST | `/orders/:orderId/reviews/photos` | Buyer | Add a photo (`file`, as a data address) of one thing in the order (`itemId`) to use in a review |
| POST | `/orders/:orderId/reviews` | Buyer | Review one thing in the order. Answers 409 when it wasn't sent yet, or was reviewed before. See [reviews.md](reviews.md) |
| DELETE | `/orders/:orderId/reviews/:reviewId` | Buyer | Delete it, with its photos |
| POST | `/visitor-orders/:linkKey/reviews`, and the others | Whoever has the link | The same three, without an account |
| POST | `/reviews/:reviewId/reports` | Anyone | Say what is wrong with a review: `reason` is `FAKE`, `RUDE`, `PRIVATE_DETAILS`, `NOT_ABOUT_IT` or `OTHER` |
| GET | `/seller/reviews` | Seller | Reviews of the stall's things, 6 on a `page`. `show=unanswered` keeps the ones without a reply |
| POST, DELETE | `/seller/reviews/:reviewId/reply` | Seller | Write, change or delete the reply |

```json
{
  "itemId": "ORDER_ITEM_ID",
  "rating": 5,
  "comment": "Three weeks of daily runs, and they still look new.",
  "fit": "AS_EXPECTED",
  "usualSize": "EU 41",
  "photoIds": []
}
```

## Messages

A buyer and a stall write to each other about one product or one order. See [messages.md](messages.md).

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/chats` | Signed in | Your conversations, 20 on a `page`, with the newest message on top |
| GET | `/chats/unread-count` | Signed in | How many have something you haven't read |
| POST | `/chats/products/:productId` | Signed in | Ask about something in the shop. Answers with the `chatId` and the message |
| POST | `/chats/orders/:orderId` | Buyer | Write to the stall `storeId` about your order |
| GET | `/chats/:chatId` | Buyer | The newest 30 messages, or the ones `before` a message |
| POST | `/chats/:chatId/messages` | Buyer | Write in it. Answers 409 when it was closed or the stall is gone, and 429 after 30 messages in an hour |
| POST | `/chats/:chatId/read` | Buyer | Read up to `messageId` |
| POST | `/chats/:chatId/reports` | Buyer | Report it, with a `reason` (`RUDE`, `PAY_ELSEWHERE`, `SPAM` or `OTHER`) and a `note` |
| GET, POST | `/seller/chats`, and the others | Seller | The same for a stall, without the count and the products. `POST /seller/chats/orders/:orderId` writes to the buyer of an order |
| POST | `/visitor-orders/:linkKey/chats` | Whoever has the link | Write to the stall `storeId`, without an account |
| GET, POST | `/visitor-orders/:linkKey/chats/:chatId`, and the others | Whoever has the link | Read, write, mark as read and report what is about that order |

## Notifications

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/notifications` | Yes | Notification list |
| GET | `/notifications/unread-count` | Yes | Unread count |
| PATCH | `/notifications/read-all` | Yes | Mark all read |
| PATCH | `/notifications/:id/read` | Yes | Mark one read |

## Admin

Admin routes require an authenticated `ADMIN` user. Support staff (`SUPPORT`) can use the five that say so. See [support-staff.md](support-staff.md).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/admin/dashboard/stats` | Admin stats and analytics |
| GET | `/admin/work` | Everything that waits for an administrator, whoever has waited longest first, 20 on a `page`. `show` keeps one group: `stalls`, `products`, `returns`, `reports` or `money`. See [admin-work-list.md](admin-work-list.md) |
| GET | `/admin/seller-applications/pending` | Pending seller applications |
| PATCH | `/admin/seller-applications/:id/approve` | Approve seller |
| PATCH | `/admin/seller-applications/:id/reject` | Reject seller |
| PATCH | `/admin/seller-applications/:id/suspend` | Suspend seller |
| GET | `/admin/products/pending` | Pending product moderation |
| GET | `/admin/products/:id` | Product moderation detail |
| PATCH | `/admin/products/:id/approve` | Approve product. With `seenAt`, the `updatedAt` of what the administrator saw, the answer is 409 if the seller changed it since |
| PATCH | `/admin/products/:id/reject` | Reject product. The seller can read the reason |
| GET | `/admin/categories` | Category list |
| GET | `/admin/categories/tree` | Category tree |
| POST | `/admin/categories` | Create category |
| PATCH | `/admin/categories/:id` | Update category |
| PATCH | `/admin/categories/:id/activate` | Activate category |
| PATCH | `/admin/categories/:id/deactivate` | Deactivate category |
| GET | `/admin/reports?from=2026-12-01&to=2026-12-31&timeZone=Africa/Addis_Ababa` | Sales, orders, best stalls, searches without results and visits, for a year at most. See [reports.md](reports.md) |
| GET | `/admin/reports/files/:file` | The text of a CSV file for the same days: `orders`, `stalls`, `days` or `searches` |
| GET | `/admin/fees` | The usual fee, and the categories with another one |
| PUT | `/admin/fees` | Replace all fees. Send them as they were (`from`) and as they should be (`to`); 409 when someone else changed them first |
| GET | `/admin/home` | Draft home page, or the published one when there is no draft |
| GET | `/admin/home/preview` | The draft as shoppers would see it |
| GET | `/admin/home/preview/collections/:slug` | One drafted collection |
| PUT | `/admin/home/draft` | Save the draft |
| POST | `/admin/home/draft/discard` | Go back to the published page |
| POST | `/admin/home/publish` | Publish the draft |
| POST | `/admin/home/photos` | Upload a photo for the home page |
| GET | `/admin/orders` | Also support staff. Admin order list, 30 on a page. `search` looks in order numbers, names and emails, `refunds=stuck` keeps the orders with a refund that didn't get through, and `returns=waiting` those with a return that waits for an administrator |
| GET | `/admin/orders/:id` | Also support staff, without the payment reference. Admin order detail |
| PATCH | `/admin/orders/:id/status` | Update order status, except to cancelled or refunded |
| GET | `/admin/reviews` | Reviews with open reports, 6 on a `page`. `show=taken-down` gives the ones that are gone, and `id` only that one |
| POST | `/admin/reviews/:reviewId/decision` | `KEEP`, `TAKE_DOWN`, `REMOVE_REPLY` or `PUT_BACK`, with a `reason` when words go away. Answers 409 when it was already decided |
| GET | `/admin/chats` | Also support staff. Conversations that someone reported, 20 on a `page`, without the messages. `show=closed` gives the ones that were closed |
| GET | `/admin/chats/:chatId` | Also support staff. The messages of one that was reported or closed. Others answer 404, and the audit log keeps who read it |
| POST | `/admin/chats/:chatId/decision` | `KEEP`, `CLOSE` with a `reason` for both sides, or `OPEN`. Answers 409 when it was already decided |
| POST | `/admin/returns/:returnId/answer` | The same as for a stall, and also after the stall has answered |
| GET | `/admin/returns/:returnId/messages` | Also support staff. What the buyer and the stall wrote about that order, 30 at a time (`before`). Answers 404 when the return doesn't wait for an administrator, and the audit log keeps who read it |
| POST | `/admin/orders/:orderId/refunds` | Give money back for one stall's part (`storeId`) of an order |
| POST | `/admin/orders/:orderId/refunds/:refundId/settle` | When a refund didn't get through: send it `AGAIN` after a bank refused it, or note that the buyer got it `ANOTHER_WAY` |
| GET | `/admin/team` | Administrators and support staff |
| POST | `/admin/team` | Make the account with this `email` one of the support staff. Answers 404 when there is no account, and 409 when they can't join, with the reason |
| DELETE | `/admin/team/:userId` | Take someone off the support staff. They stay a buyer |
| GET | `/admin/problems` | What went wrong in the shop, 20 on a `page`, with the newest first. See [alerts.md](alerts.md) |
| DELETE | `/admin/problems/:id` | It is solved. Answers 404 when someone else has already said so |
| GET | `/admin/stuck-payments` | Payments that never became an order, and whose refund doesn't get to the buyer, 20 on a `page` |
| POST | `/admin/stuck-payments/:id/settle` | Note that the buyer got the money another way, so that we stop trying. Answers 409 during a try, and when it was already settled |

### Reject product

```json
{
  "reason": "Product images need improvement."
}
```

### Update admin order status

```json
{
  "status": "DELIVERED",
  "reason": "Production QA fulfillment complete."
}
```
