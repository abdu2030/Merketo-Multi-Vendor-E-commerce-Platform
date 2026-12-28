# DTO Validation and Mass-Assignment Audit

Stage 7 audit date: 2026-07-13

Global request validation is enabled in `apps/api/src/main.ts` with:
- `whitelist: true`
- `forbidNonWhitelisted: true`
- `transform: true`
- centralized validation error formatting

Protected client-controlled fields are not present in public write DTOs: `role`, `isAdmin`, `isVerified`, `vendorId`, `ownerId`, `paymentStatus`, `orderTotal`, `commissionRate`, `passwordHash`, `refreshTokenHash`, `createdAt`, and `updatedAt`.

| Endpoint | DTO / Input Contract | Database Field Mapping |
| --- | --- | --- |
| `POST /auth/register` | `RegisterDto` | Explicit `user.create.data` with forced `Role.BUYER` and hashed password |
| `POST /auth/login` | `LoginDto` | No write from body; creates mapped refresh session after credential verification |
| `POST /auth/password-reset/request` | `RequestPasswordResetDto` | Explicit reset token hash and expiration fields |
| `POST /auth/password-reset/confirm` | `ResetPasswordDto` | Explicit password hash update and reset-token clearing |
| `POST /auth/password/change` | `ChangePasswordDto` | Explicit password hash update and reset-token clearing |
| `POST /auth/refresh` | `RefreshTokenDto` or HTTP-only cookie | Explicit refresh-session rotation fields inside transaction |
| `POST /auth/logout` | `RefreshTokenDto` or HTTP-only cookie | Explicit `revokedAt` update for the token family found by hash |
| `PUT /users/profile` | `UpdateProfileDto` | Name without links, and phone number; explicit fields, with the user from the token |
| `POST /admin/team` | `AddToTeamDto` | Only an email address, to find the account. The role never comes from the request |
| `PUT /admin/fees` | `UpdateFeesDto` | Whole numbers from 0 to 5000 for the usual fee and for each category once; the category must exist |
| `POST /users/profile/close` | `CloseAccountDto` | Password only, with the user from the token |
| `POST /users/addresses` | `AddressDto` | Explicit address field mapping with `userId` from token |
| `PUT /users/addresses/:addressId` | `AddressDto` + `ParseCuidPipe` | Explicit address field mapping, only where the id and the user from the token match |
| `DELETE /users/addresses/:addressId` | `ParseCuidPipe` route param | Owner-scoped delete by address id and user id |
| `PATCH /users/addresses/:addressId/default` | `ParseCuidPipe` route param | Explicit owner-scoped update flow |
| `POST /cart/items` | `AddCartItemDto` | Explicit cart item fields with cart from token user or cart key |
| `POST /cart/again` | `BuyAgainDto` | Only says which order; the things and how many come from that order, the cart from the token user or cart key |
| `PATCH /cart/items/:itemId` | `UpdateCartItemDto` + `ParseCuidPipe` | Explicit quantity update after cart ownership check |
| `DELETE /cart/items/:itemId` | `ParseCuidPipe` route param | Owner-scoped delete by cart id and item id |
| `DELETE /cart` | No body | Owner-scoped delete by active cart id |
| `POST /checkout/sessions` | `CreateCheckoutSessionDto` | Address id validated; payment/order fields built server-side; `expected` is only compared, never charged |
| `POST /checkout/visitor-sessions` | `CreateVisitorCheckoutDto` | Email, name and address; payment/order fields built server-side; `expected` is only compared, never charged |
| `POST /orders/:orderId/reviews`, and the same for visitors | `WriteReviewDto` | Explicit review fields, with the product and the buyer from the order; text without links; ids of photos, never addresses |
| `POST /orders/:orderId/reviews/photos`, and the same for visitors | `ReviewPhotoDto` | Only the photo itself, so the API never fetches an address from a buyer |
| `POST /reviews/:reviewId/reports` | `ReportReviewDto` + `ParseCuidPipe` | One of five reasons, and a note that only administrators read |
| `POST /seller/reviews/:reviewId/reply` | `ReplyDto` + `ParseCuidPipe` | A text without links |
| `POST /admin/reviews/:reviewId/decision` | `DecideReviewDto` + `ParseCuidPipe` | One of four decisions; a reason is needed when words go away |
| `POST /chats/orders/:orderId`, and the same for visitors | `WriteToStallDto` | A text without links, and a stall that has to be in the order |
| `POST /chats/products/:productId`, `/chats/:chatId/messages`, `/seller/chats/orders/:orderId`, and the same for visitors and stalls | `WriteDto` + `ParseCuidPipe` | A text without links; who writes and the time come from the server |
| `POST /chats/:chatId/read`, and the same for visitors and stalls | `MarkReadDto` | A message that has to be in the same conversation |
| `POST /chats/:chatId/reports`, and the same for visitors and stalls | `ReportChatDto` | One of four reasons, and a note that only the marketplace team reads |
| `POST /admin/chats/:chatId/decision` | `DecideChatDto` + `ParseCuidPipe` | One of three decisions; a reason is needed to close one |
| `POST /seller-applications` | `CreateSellerApplicationDto` | Explicit application fields with `userId` from token |
| `PATCH /seller/store/settings` | `UpdateStoreSettingsDto` | Explicit seller profile/store update maps; the awning is one of five known colours |
| `PUT /seller/store/pause` | `PauseStallDto` | Only a day, from tomorrow and at most a year ahead; store id from the token |
| `PUT /seller/store/sale-prices/:productId` | `SetSalePriceDto` + `ParseCuidPipe` | Whole cents and days only; the old price and whether it is a real one come from the server |
| `PUT /seller/store/delivery` | `UpdateDeliveryDto` | Known places only, once each; whole cents and days within limits; store id from the token |
| `PATCH /seller/products/stock` | `ChangeStockDto` | 1 to 500 whole numbers within limits, one for each thing; ownership of every product checked first |
| `POST /seller/products/drafts` | `StartDraftDto` | Only a name and a category; everything else starts empty |
| `POST /seller/products` | `CreateSellerProductDto` | Explicit product, variant, audit, and inventory mappings; no photo addresses |
| `PATCH /seller/products/:id` | `UpdateSellerProductDto` + `ParseCuidPipe` | Explicit product/variant mappings after ownership check; photos by id only, never by address; whether it goes back to review is decided here, not by the browser |
| `PATCH /seller/products/:id/archive` | `ParseCuidPipe` route param | Explicit status update after ownership check |
| `DELETE /seller/products/:id` | `ParseCuidPipe` route param | Deletes only what isn't on sale, in review or being paid for, and was never ordered |
| `POST /seller/uploads/store/logo` | `UploadImageDto` | Explicit store logo URL update after store ownership check |
| `POST /seller/uploads/store/banner` | `UploadImageDto` | Explicit store banner URL update after store ownership check |
| `POST /seller/uploads/products/:productId/images` | `UploadProductImageDto` + `ParseCuidPipe` | Explicit product image create after product ownership check |
| `PATCH /seller/orders/:orderId/parcel` | `UpdateParcelDto` + `ParseCuidPipe` | 1 to 100 different ids, all checked against the store and the order; explicit fulfillment fields |
| `POST /orders/:orderId/returns`, `POST /visitor-orders/:linkKey/returns` | `AskForReturnDto` | The amount is only compared, never paid out; a note without links; ids of photos, never addresses |
| `POST /orders/:orderId/returns/photos`, `POST /visitor-orders/:linkKey/returns/photos` | `PhotoDto` | Only the photo itself, so the API never fetches an address from a buyer |
| `POST /orders/:orderId/returns/:returnId/sent`, and the same for visitors | `SendBackDto` | A courier's name and a number, both without a web address |
| `POST /orders/:orderId/returns/:returnId/arrived`, and the same for visitors | `ArrivedDto` | Things in that return, each once, and how many |
| `POST /orders/:orderId/returns/:returnId/help`, and the same for visitors | `AskForHelpDto` | A note that only the marketplace team reads |
| `POST /seller/returns/:returnId/answer`, `POST /admin/returns/:returnId/answer` | `AnswerReturnDto` + `ParseCuidPipe` | One of two answers, and a text without links |
| `GET /admin/returns/:returnId/messages` | `ReadChatDto` + `ParseCuidPipe` | The id of the oldest message that is on the page already |
| `POST /orders/:id/cancel`, `POST /visitor-orders/:linkKey/cancel` | `CancelOrderDto` | The amount is only compared, never paid out |
| `POST /seller/orders/:orderId/refunds` | `GiveBackDto` + `ParseCuidPipe` | Whole cents, checked against what is left; a reason without links; a return of the same order and stall, or none |
| `PATCH /notifications/read-all` | No body | Owner-scoped notification update |
| `PATCH /notifications/:id/read` | `ParseCuidPipe` route param | Owner-scoped notification update |
| `POST /admin/categories` | `CreateCategoryDto` | Explicit category create fields and admin audit actor |
| `PATCH /admin/categories/:id` | `UpdateCategoryDto` + `ParseCuidPipe` | Explicit category update fields and admin audit actor |
| `PATCH /admin/categories/:id/activate` | `ParseCuidPipe` route param | Explicit active flag update |
| `PATCH /admin/categories/:id/deactivate` | `ParseCuidPipe` route param | Explicit active flag update |
| `PATCH /admin/orders/:id/status` | `UpdateAdminOrderStatusDto` + `ParseCuidPipe` | Explicit status update and audit record |
| `POST /admin/orders/:orderId/refunds` | `AdminGiveBackDto` + `ParseCuidPipe` | As for sellers, with the stall's id |
| `POST /admin/orders/:orderId/refunds/:refundId/settle` | `SettleRefundDto` + `ParseCuidPipe` | One of two answers, only for a refund that didn't get through |
| `PATCH /admin/products/:id/approve` | `ApproveProductDto` + `ParseCuidPipe` | Explicit product status update and audit record; only as it was seen |
| `PATCH /admin/products/:id/reject` | `RejectProductDto` + `ParseCuidPipe` | Explicit product status update and audit record |
| `PATCH /admin/seller-applications/:id/approve` | `ParseCuidPipe` route param | Explicit seller/store/user status updates and audit records |
| `PATCH /admin/seller-applications/:id/reject` | `RejectSellerApplicationDto` + `ParseCuidPipe` | Explicit rejection/status updates and audit records |
| `PATCH /admin/seller-applications/:id/suspend` | `SuspendSellerApplicationDto` + `ParseCuidPipe` | Explicit suspension/status updates and audit records |

Query validation is handled by explicit DTOs for product listing, notification listing, seller product filters, seller order filters, admin order filters, and admin category include-inactive filters.