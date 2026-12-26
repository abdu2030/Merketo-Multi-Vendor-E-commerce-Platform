# Sending a parcel

A seller says how far a parcel is, not how far each thing in it is. `PATCH /seller/orders/:orderId/parcel` takes the `itemIds` that go together, with one status, courier and tracking number. All of them change, or none do.

There is no table of parcels. Each `order_items` row keeps its own status, courier, tracking number and times, so what one stall sold in one order can also leave in several parcels. The seller's pages put together what belongs together, in `groupByParcel()` of `lib/seller-orders.ts`: everything that is still at the stall is one parcel, and what has left is grouped by its status, courier and tracking number.

## What the API refuses

- An id that isn't in that order, or that belongs to another stall: 404. It doesn't say which one.
- Something that was cancelled or refunded in the meantime: 409, with its name, so that the seller takes it out of the box.
- Back to the stall, when the buyer has asked to return something in it: 409.
- “Sent” without a courier or a tracking number: 400.

## What the buyer hears

One email when a parcel leaves, one when its courier or number changes, and one when it has arrived. It names everything in the parcel. There is no email when:

- nothing changed,
- a number is put right after the parcel arrived, or
- a parcel turns out to be still at the stall. The order page shows that.

When “Delivered” was a mistake and a parcel goes back to “Sent”, the buyer hears again that it is on the way.
