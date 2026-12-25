# Reviews

Someone who bought a thing says what they think of it. The stall can reply, anyone can report it, and an administrator decides about reports.

## Who can write one

- Whoever got the thing: from the moment the stall has sent it, and also when they sent it back later. What was cancelled was never in their hands, so it can't be reviewed.
- Each person reviews a product once, whatever the size and however often they bought it. Their email address says who they are, so buying it once with an account and once without one doesn't count as two people.
- A stall's owner can't review their own things, with their account or with the same email address.
- A review is written from the order that it belongs to. Someone without an account uses the link in their emails.

## What it says

- 1 to 5 stars and 10 to 1,000 characters, without web or email addresses.
- Up to 4 photos. The browser makes them smaller before it sends them, which also takes out where they were made. The API takes only the photo itself, never an address, and at most 12 for each thing in an order.
- When they bought it in a size: how it fits, and the size they usually wear. Both can be left out.

Everyone sees a first name and one letter, such as "Sara K.", with what they bought. Someone who typed an address where their name should be is "A buyer". The API never hands out the whole name, or the id of an account or an order.

A product shows "Fit: true to size", "runs small" or "runs large" when at least 3 people said how it fits, and more than half of them agree.

## Changing your mind

A buyer can delete their review, and then write a new one. The photos are deleted at Cloudinary too. When that fails, the API logs it, and the review is gone anyway. The stall gets one email for each thing in an order, however often the buyer starts again.

## The stall's reply

A stall replies once to each review, in 5 to 600 characters without web or email addresses, and can change or delete the reply. The buyer gets one email, about the first reply.

## Reports

- Anyone can report a review, with a reason and a note. Someone with an account counts once until an administrator decides, and can report what comes after that.
- A report never hides a review by itself. Otherwise a few people could make every bad review of a stall go away.
- At most 20 reports are kept for each review. More wouldn't change anything.

An administrator finds them under Reviews, the ones with the most reports first, and decides:

| Decision | What happens |
| --- | --- |
| Keep it | Only the reports go. Nobody gets an email. |
| Take it down | Only the buyer still sees it, with the reason. Its stars no longer count, and the buyer gets an email. They can't delete it or write another one. |
| Remove the reply | The review stays. The stall gets an email with the reason, and can write a new reply. |
| Put it back | For a review that was taken down. Everyone sees it again, and its stars count again. |

The reports go away with every decision. The audit log keeps their reasons.

The photos of a review that was taken down stay at Cloudinary, because it can come back. Someone who kept the address of such a photo can still open it.

## The stars of a product

`averageRating` and `reviewCount` are saved with the product, because lists and searches use them. Everyone who changes the reviews of a product waits for the others who do the same (`lockReviews`), and then counts again (`countStars`), so that no star gets lost.

Reviews from before this version have no order. They keep their photos as plain addresses, and don't say what size someone bought.
