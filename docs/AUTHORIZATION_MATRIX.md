# Authorization Matrix

Stage 6 audit date: 2026-07-13

Principles applied:
- Identity comes from `JwtAuthGuard` and `@CurrentUser()` for protected endpoints.
- Role decisions use `RolesGuard` and `@Roles(...)`.
- Resource ownership is enforced in backend services with scoped queries or explicit owner checks.
- Cross-owner resource-by-ID lookups return `404` where resource existence should be hidden.
- Admin-only endpoints require both authentication and `Role.ADMIN`. Support staff can only look things up, see `docs/support-staff.md`.

| Method | Route | Auth Required | Allowed Roles | Ownership Check | Returned Sensitive Data |
| --- | --- | --- | --- | --- | --- |
| POST | `/auth/register` | No | Public | Creates current account only; role forced to BUYER | Access token and refresh session; no password hash |
| POST | `/auth/login` | No | Public | Login by credentials only; administrators also need a code from their app, and support staff one from their email | Access token and refresh session; no password hash |
| POST | `/auth/password-reset/request` | No | Public | Generic response prevents account enumeration | Reset token only in test env |
| POST | `/auth/password-reset/confirm` | No | Public | Single-use reset token hash lookup | None |
| POST | `/auth/password/change` | Yes | Any authenticated user | `user.id` from verified token | None |
| POST | `/auth/refresh` | Refresh token/cookie | Session holder | Hash lookup, expiration, revocation, rotation with a 60-second retry, family reuse detection | New token pair |
| POST | `/auth/logout` | Refresh token/cookie | Session holder | Revokes the token family found by hash | None; clears refresh cookie |
| POST | `/auth/logout-all` | Yes | Any authenticated user | Revokes all sessions for `user.id` from verified token | None; clears refresh cookie |
| GET | `/auth/me` | Yes | Any authenticated user | Verified token subject only | Minimal token user claims |
| GET | `/users/profile` | Yes | Any authenticated user | `user.id` from verified token | Own profile only; no password/session fields |
| PUT | `/users/profile` | Yes | Any authenticated user | `user.id` from verified token | Own name and phone number; email, role and status not accepted |
| POST | `/users/profile/close` | Yes | Any authenticated user without a stall or a place in the team | `user.id` from verified token, and the password | Password only |
| GET | `/users/addresses` | Yes | Any authenticated user | `Address.userId = user.id` | Own addresses only |
| POST | `/users/addresses` | Yes | Any authenticated user | Created with `user.id`; body userId ignored/not accepted | Own address fields |
| PUT | `/users/addresses/:addressId` | Yes | Any authenticated user | `Address.id + userId`; returns 404 if not owned | Own address fields |
| DELETE | `/users/addresses/:addressId` | Yes | Any authenticated user | `Address.id + userId`; returns 404 if not owned | None |
| PATCH | `/users/addresses/:addressId/default` | Yes | Any authenticated user | `Address.id + userId`; returns 404 if not owned | Own address fields |
| GET | `/cart` | Optional | Any authenticated user, or a visitor | Active cart by `user.id`, or by the hash of `X-Cart-Key` | Own cart only |
| GET | `/cart/summary` | Optional | Any authenticated user, or a visitor | Active cart by `user.id`, or by the hash of `X-Cart-Key` | Own cart summary |
| GET | `/cart/delivery` | Optional | Any authenticated user, or a visitor | Active cart by `user.id`, or by the hash of `X-Cart-Key` | Delivery of own cart |
| GET | `/cart/discount` | Optional | Any authenticated user, or a visitor | Active cart by `user.id`, or by the hash of `X-Cart-Key`; 300 an hour for each address | What a discount code takes off own cart |
| GET | `/cart/count` | Optional | Any authenticated user, or a visitor | Active cart by `user.id`, or by the hash of `X-Cart-Key` | Own cart count |
| POST | `/cart/items` | Optional | Any authenticated user, or a visitor | Active cart by `user.id`, or by the hash of `X-Cart-Key`; product must be purchasable | Own cart only |
| POST | `/cart/again` | Optional | Any authenticated user, or a visitor | Order by `Order.id + buyerId`, or by the key of its link; 404 otherwise. Active cart by `user.id`, or by the hash of `X-Cart-Key` | Own cart, and why something from the order isn't in it |
| PATCH | `/cart/items/:itemId` | Optional | Any authenticated user, or a visitor | Cart item scoped by active cart id for `user.id`, or by the hash of `X-Cart-Key` | Own cart only |
| DELETE | `/cart/items/:itemId` | Optional | Any authenticated user, or a visitor | Delete by `itemId + cartId` for `user.id`, or by the hash of `X-Cart-Key` | Own cart only |
| DELETE | `/cart` | Optional | Any authenticated user, or a visitor | Active cart by `user.id`, or by the hash of `X-Cart-Key` | Own cart only |
| POST | `/cart/merge` | Yes | Any authenticated user | Visitor cart by the hash of `X-Cart-Key`; moved to `user.id` | Own cart only |
| POST | `/checkout/sessions` | Yes | Any authenticated user | Checkout created for `user.id` cart | Stripe checkout URL; no raw payment secrets |
| POST | `/checkout/visitor-sessions` | No | Visitor | Cart by the hash of `X-Cart-Key`; limited per address | Stripe checkout URL; no raw payment secrets |
| GET | `/checkout/sessions/:sessionId` | Optional | Any authenticated user, or a visitor | Payment by `user.id`, or by the hash of `X-Cart-Key`; 404 if not owned | How their own payment ended |
| POST | `/checkout/webhooks/stripe` | Stripe signature | Stripe | Signature and raw body verification | No user data returned |
| GET | `/orders` | Yes | Any authenticated user | `Order.buyerId = user.id` | Own orders; processor ref omitted |
| GET | `/orders/:id` | Yes | Any authenticated user | `Order.id + buyerId`; 404 if not owned | Own order detail; processor ref omitted |
| POST | `/orders/:id/cancel` | Yes | Any authenticated user | `Order.id + buyerId`; 404 if not owned; only what the stall hasn't sent | Own order detail |
| GET | `/visitor-orders/:linkKey` | No | Whoever has the link | 256-bit random key from the order's emails; 404 if unknown | One order; processor ref omitted |
| POST | `/visitor-orders/:linkKey/cancel` | No | Whoever has the link | The same key; the money can only go back to the way it was paid | One order; processor ref omitted |
| POST | `/orders/:orderId/returns`, `/orders/:orderId/returns/photos` | Yes | Any authenticated user | `Order.id + buyerId`; 404 if not owned; only what was sent, for 30 days after it arrived, and only photos of the same order | Own order detail |
| POST | `/visitor-orders/:linkKey/returns`, `/visitor-orders/:linkKey/returns/photos` | No | Whoever has the link | The same key and the same rules | One order; processor ref omitted |
| POST | `/orders/:orderId/returns/:returnId/sent`, `/withdraw`, `/arrived`, `/help` | Yes | Any authenticated user | `Order.id + buyerId` and `OrderReturn.id + orderId`; 404 if not owned | Own order detail |
| POST | `/visitor-orders/:linkKey/returns/:returnId/sent`, `/withdraw`, `/arrived`, `/help` | No | Whoever has the link | The same key and the same rules | One order; processor ref omitted |
| POST | `/visitor-orders/links` | No | Public | Sends the links by email to the address they belong to, 3 times in 15 minutes; the answer is always the same | None |
| GET | `/products` | No | Public | Public catalog filters approved data | Public product data |
| GET | `/products/:slug` | No | Public | Public approved product by slug | Public product detail |
| GET | `/search/suggestions` | No | Public | Public catalog filters approved data | Public product, stall and category names |
| GET | `/home` | No | Public | Published home page only; never a draft | Public product and stall data |
| GET | `/home/collections/:slug` | No | Public | Published collections only; 404 otherwise | Public product data |
| GET | `/products/:productId/reviews` | No | Public | Product reviews only | Public review data |
| POST | `/orders/:orderId/reviews`, `/orders/:orderId/reviews/photos` | Yes | Any authenticated user | `Order.id + buyerId` and `OrderItem.id + orderId`; 404 if not owned; only what was sent, once for each product, never of their own stall, and only photos of the same thing | Own order detail |
| DELETE | `/orders/:orderId/reviews/:reviewId` | Yes | Any authenticated user | `Review.id + buyerId`; 404 if not owned; 409 after an administrator took it down | Own order detail |
| POST, DELETE | `/visitor-orders/:linkKey/reviews`, and the two others | No | Whoever has the link | The same key and the same rules; only reviews from that order can be deleted | One order; processor ref omitted |
| POST | `/reviews/:reviewId/reports` | No | Public | Only reviews that everyone can see; once for each account until an administrator decides, and at most 20 | None |
| GET | `/chats`, `/chats/unread-count`, `/chats/:chatId` | Yes | Any authenticated user | `Chat.id + buyerId`; 404 if not owned | What the person and the stall wrote |
| POST | `/chats/products/:productId`, `/chats/orders/:orderId` | Yes | Any authenticated user | A product in the shop, or `Order.id + buyerId` with a stall that is in it; never their own stall | The message |
| POST | `/chats/:chatId/messages`, `/chats/:chatId/read`, `/chats/:chatId/reports` | Yes | Any authenticated user | `Chat.id + buyerId`; 404 if not owned; 409 after an administrator closed it | The message, or none |
| GET, POST | `/visitor-orders/:linkKey/chats`, and the others | No | Whoever has the link | The key of one order; only conversations about that order | What the buyer and the stall wrote |
| POST | `/seller-applications` | Yes | Any authenticated user but the marketplace team | Application created for `user.id` | Own application data |
| GET | `/seller-applications/me` | Yes | Any authenticated user | Application lookup by `user.id` | Own seller application |
| GET | `/seller/dashboard` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id` | Own store metrics only |
| GET | `/seller/today` | Yes | SELLER | Approved store resolved by `user.id` | Own orders to send with the city, without the buyer's name or address; own sales, rating and stock |
| GET | `/seller/store/settings` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id` | Own store settings |
| PATCH | `/seller/store/settings` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id`; protected ids/status not accepted | Own store settings |
| PUT, DELETE | `/seller/store/pause` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id`; store id not accepted | Whether the own store is paused, and until when |
| GET | `/seller/store/delivery` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id` | Own delivery prices |
| PUT | `/seller/store/delivery` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id`; store id not accepted | Own delivery prices |
| GET | `/seller/store/sale-prices` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id` | Own products, and their sales |
| PUT, DELETE | `/seller/store/sale-prices/:productId` | Yes | SELLER | 404 unless the product belongs to the seller's own store | The sale of an own product |
| GET | `/seller/store/discounts` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id` | Own discount codes and how often each was used |
| POST | `/seller/store/discounts` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id`; store id not accepted; 409 if the code is taken | Own discount codes |
| PUT, DELETE | `/seller/store/discounts/:id` | Yes | SELLER | 404 unless the code belongs to the seller's own store | Own discount codes |
| GET | `/seller/products` | Yes | SELLER | Store resolved by `sellerProfile.userId = user.id` | Own products only |
| GET | `/seller/products/:id` | Yes | SELLER | Product owner `store.sellerProfile.userId`; 404 if not owned | Own product detail |
| GET | `/seller/products/stock` | Yes | SELLER | `store.sellerProfile.userId = user.id` | Stock of own products only |
| PATCH | `/seller/products/stock` | Yes | SELLER | Every product `store.sellerProfile.userId = user.id`; 404 and nothing saved if one isn't owned | Stock of the changed products |
| POST | `/seller/products/drafts` | Yes | SELLER | Store id derived from `user.id`; store id not accepted | Own draft |
| POST | `/seller/products` | Yes | SELLER | Store id derived from `user.id`; protected storeId not accepted | Created own product |
| PATCH | `/seller/products/:id` | Yes | SELLER | Product owner check; sellers limited to editable statuses | Own product detail |
| PATCH | `/seller/products/:id/archive` | Yes | SELLER | Product owner check | Own product detail |
| DELETE | `/seller/products/:id` | Yes | SELLER | Product owner check; 409 when on sale, in review, being paid for or ever ordered | Id of the deleted product |
| POST | `/seller/uploads/store/logo` | Yes | SELLER | Store resolved by `user.id` | Own store media URL |
| POST | `/seller/uploads/store/banner` | Yes | SELLER | Store resolved by `user.id` | Own store media URL |
| POST | `/seller/uploads/products/:productId/images` | Yes | SELLER | Product owner check | Own product image URL |
| GET | `/seller/orders` | Yes | SELLER | Store resolved by `user.id`; items scoped to store id | Own revenue/order item metrics; the buyer's name, email, and until it arrives also the delivery address and phone for the courier |
| GET | `/seller/orders/:itemId` | Yes | SELLER | `OrderItem.id + storeId`; 404 if not owned | Own seller order item; processor ref omitted |
| PATCH | `/seller/orders/:orderId/parcel` | Yes | SELLER | Every `OrderItem.id` + `orderId` + `storeId`; 404 if one isn't theirs | Own order items in the parcel |
| GET | `/seller/payouts` | Yes | SELLER | Approved store resolved by `user.id` | Own payouts and the orders that wait for one |
| GET | `/seller/payouts/:id` | Yes | SELLER | `Payout.id` + own approved store; 404 if not owned | Own payout with its sales and refunds; the account's last four digits |
| GET | `/seller/payouts/account` | Yes | SELLER | Approved store resolved by `user.id` | Bank, name and the last four digits |
| PUT | `/seller/payouts/account` | Yes | SELLER | Approved store resolved by `user.id`; needs the password again, with its own limit on guesses; the seller gets an email | Bank, name and the last four digits |
| GET | `/seller/returns` | Yes | SELLER | Approved store resolved by `user.id`; only its own returns | Own returns |
| GET | `/seller/reviews` | Yes | SELLER | Approved store resolved by `user.id`; only reviews of its own products that everyone can see | Public review data |
| POST, DELETE | `/seller/reviews/:reviewId/reply` | Yes | SELLER | `Review.id` + own approved store; 404 if not owned | None |
| GET, POST | `/seller/chats`, and the others | Yes | SELLER | `Chat.id` + own open store by `user.id`; 404 if not owned; starts only about an order with its own products | What buyers wrote to the stall, with a first name and one letter |
| POST | `/seller/returns/:returnId/answer` | Yes | SELLER | `OrderReturn.id + storeId`; 404 if not owned; not after an administrator has said no | None |
| POST | `/seller/orders/:orderId/refunds` | Yes | SELLER | Approved store resolved by `user.id`; only its own items and delivery; 404 if it has none in the order | None |
| GET | `/notifications` | Yes | Any authenticated user | `Notification.userId = user.id` | Own notifications |
| GET | `/notifications/unread-count` | Yes | Any authenticated user | `Notification.userId = user.id` | Own unread count |
| PATCH | `/notifications/read-all` | Yes | Any authenticated user | `Notification.userId = user.id` | Own update count |
| PATCH | `/notifications/:id/read` | Yes | Any authenticated user | `Notification.id + userId`; 404 if not owned | Own notification |
| GET | `/categories` | No | Public | Public categories | Public category data |
| GET | `/fees` | No | Public | Without the names of hidden categories | What selling here costs |
| GET | `/categories/tree` | No | Public | Public category tree | Public category data |
| GET | `/admin/dashboard/stats` | Yes | ADMIN | Admin role gate | Platform aggregate data |
| GET | `/admin/work` | Yes | ADMIN | Admin role gate | What waits for a decision, with the names of buyers and stalls |
| GET | `/admin/orders` | Yes | ADMIN, SUPPORT | Role gate; support staff are looked up in the database each time | Admin order list with buyer contact/payment status |
| GET | `/admin/orders/:id` | Yes | ADMIN, SUPPORT | The same; 404 if missing | Admin order detail, includes provider ref only for administrators |
| PATCH | `/admin/orders/:id/status` | Yes | ADMIN | Admin role gate; actor from `user.id` | Admin order detail |
| GET | `/admin/reviews` | Yes | ADMIN | Admin role gate | Reported reviews with their order id; never who reported them |
| POST | `/admin/reviews/:reviewId/decision` | Yes | ADMIN | Admin role gate; actor from `user.id` | None |
| GET | `/admin/chats`, `/admin/chats/:chatId` | Yes | ADMIN, SUPPORT | The same; messages only of a conversation that was reported or closed, 404 otherwise; reading is logged | The reports, and the messages of that one |
| POST | `/admin/chats/:chatId/decision` | Yes | ADMIN | Admin role gate; actor from `user.id` | None |
| POST | `/admin/returns/:returnId/answer` | Yes | ADMIN | Admin role gate; actor from `user.id` | None |
| GET | `/admin/returns/:returnId/messages` | Yes | ADMIN, SUPPORT | The same; only while the return waits for an administrator, otherwise 404; every look is in the audit log | What the buyer and the stall wrote about that order |
| POST | `/admin/orders/:orderId/refunds` | Yes | ADMIN | Admin role gate; actor from `user.id` | None |
| POST | `/admin/orders/:orderId/refunds/:refundId/settle` | Yes | ADMIN | Admin role gate; `Refund.id + orderId`; only when it didn't get through | None |
| POST | `/problems` | No | Anyone, for a page that broke | 30 an hour for each address; at most 50 different ones are kept; who it happened to is taken out | None |
| GET | `/admin/problems` | Yes | ADMIN | Admin role gate | What went wrong and where in the code, without who it happened to |
| DELETE | `/admin/problems/:id` | Yes | ADMIN | Admin role gate | None |
| POST | `/visits` | No | Anyone | Only counts; at most 100 different sites in an hour | None |
| GET | `/admin/stuck-payments` | Yes | ADMIN | Admin role gate | Payments without an order, with the buyer's name and email address and the provider ref |
| POST | `/admin/stuck-payments/:id/settle` | Yes | ADMIN | Admin role gate; actor from `user.id`; 409 during a try, or when it was already settled | None |
| GET | `/admin/payouts` | Yes | ADMIN | Admin role gate | Payouts; the whole account number only while there is something to send |
| POST | `/admin/payouts/:id/sent` | Yes | ADMIN | Admin role gate; actor from `user.id`; the account has to be that stall's; 409 if someone else was first | None |
| POST | `/admin/payouts/:id/failed` | Yes | ADMIN | Admin role gate; actor from `user.id`; 409 if someone else was first | None |
| GET | `/admin/products/pending` | Yes | ADMIN | Admin role gate | Pending product data |
| GET | `/admin/products/:id` | Yes | ADMIN | Admin role gate; 404 if missing | Product moderation detail |
| PATCH | `/admin/products/:id/approve` | Yes | ADMIN | Admin role gate; actor from `user.id` | Moderated product |
| PATCH | `/admin/products/:id/reject` | Yes | ADMIN | Admin role gate; actor from `user.id` | Moderated product |
| GET | `/admin/categories` | Yes | ADMIN | Admin role gate | Category admin data |
| GET | `/admin/categories/tree` | Yes | ADMIN | Admin role gate | Category admin data |
| POST | `/admin/categories` | Yes | ADMIN | Admin role gate; actor from `user.id` | Created category |
| PATCH | `/admin/categories/:id` | Yes | ADMIN | Admin role gate; actor from `user.id` | Updated category |
| PATCH | `/admin/categories/:id/activate` | Yes | ADMIN | Admin role gate; actor from `user.id` | Updated category |
| PATCH | `/admin/categories/:id/deactivate` | Yes | ADMIN | Admin role gate; actor from `user.id` | Updated category |
| GET | `/admin/discounts` | Yes | ADMIN | Admin role gate; only codes without a stall | The marketplace's discount codes and how often each was used |
| POST | `/admin/discounts` | Yes | ADMIN | Admin role gate; actor from `user.id` | The marketplace's discount codes |
| PUT, DELETE | `/admin/discounts/:id` | Yes | ADMIN | Admin role gate; 404 for a stall's code; actor from `user.id` | The marketplace's discount codes |
| GET | `/admin/home` | Yes | ADMIN | Admin role gate | Draft home page, uploaded photos, product and stall names |
| GET | `/admin/home/preview` | Yes | ADMIN | Admin role gate | Draft home page |
| GET | `/admin/home/preview/collections/:slug` | Yes | ADMIN | Admin role gate; 404 if missing | Draft collection |
| PUT | `/admin/home/draft` | Yes | ADMIN | Admin role gate; 409 if someone else changed it first | Draft home page |
| POST | `/admin/home/draft/discard` | Yes | ADMIN | Admin role gate; 409 if someone else changed it first | Published home page |
| POST | `/admin/home/publish` | Yes | ADMIN | Admin role gate; actor from `user.id`; 409 if someone else changed it first | Published home page |
| POST | `/admin/home/photos` | Yes | ADMIN | Admin role gate; actor from `user.id`; image files only | Uploaded photo address |
| GET | `/admin/seller-applications/pending` | Yes | ADMIN | Admin role gate | Pending seller applications |
| PATCH | `/admin/seller-applications/:id/approve` | Yes | ADMIN | Admin role gate; actor from `user.id` | Reviewed seller application |
| PATCH | `/admin/seller-applications/:id/reject` | Yes | ADMIN | Admin role gate; actor from `user.id` | Reviewed seller application |
| PATCH | `/admin/seller-applications/:id/suspend` | Yes | ADMIN | Admin role gate; actor from `user.id` | Suspended seller account/store |
| GET | `/admin/team` | Yes | ADMIN | Admin role gate | Names and email addresses of the team |
| POST | `/admin/team` | Yes | ADMIN | Admin role gate; actor from `user.id`; only a buyer with a confirmed email address and no stall; signs them out everywhere | None |
| DELETE | `/admin/team/:userId` | Yes | ADMIN | Admin role gate; actor from `user.id`; only support staff, never an administrator; signs them out everywhere | None |
| GET | `/admin/reports`, `/admin/reports/files/:file` | Yes | ADMIN | Admin role gate | What everyone sold together and each stall apart, and the number of visits, without names, email addresses or street addresses of buyers |
| GET, PUT | `/admin/fees` | Yes | ADMIN | Admin role gate; actor from `user.id`; 409 if someone else changed it first | What the marketplace keeps of each sale |
| GET, PUT | `/admin/tax` | Yes | ADMIN | Admin role gate; actor from `user.id`; 409 if someone else changed it first | The tax for each country |

## Areas Without Current Public Endpoints

| Area | Status | Authorization Note |
| --- | --- | --- |
| Inventory | Managed through seller product stock changes and audit logs | Seller product ownership required before stock changes |
| Payments | Created and updated through checkout/webhook services only | Buyer identity comes from the payment row, checked against session metadata; webhooks require Stripe signature |
| Amounts of payouts | Worked out by the API every Friday, see `docs/payouts.md` | No request sets an amount, and the API doesn't move money |
## Stage 19 Operational Authorization Review

Review date: 2026-07-17

- Admin endpoints remain role-gated with `Role.ADMIN`; no public Swagger/OpenAPI route is exposed for endpoint discovery.
- Payment state changes remain restricted to backend checkout/provider verification paths; clients cannot mark orders paid.
- Payouts: only an administrator can say that one was sent, and no request sets its amount. A seller needs their password to change where the money goes.
- Bootstrap admin creation is environment-driven and should be run only during controlled deployment or seeding. Rotate bootstrap credentials after first production use.
- Future endpoints must be added to this matrix before release with method, route, auth requirement, allowed roles, ownership check, and sensitive returned data.
