# Usable by everyone

Somebody who can't use a mouse, can't see the screen, or needs everything four times as large has to be able to do everything that other shoppers do. We follow WCAG 2.2 at level AA. Pages for sellers and administrators follow the same rules.

## Rules for every page

- **The keyboard never loses its place.** Buttons are switched off while they work. `KeepFocus` in the root layout then gives them the keyboard back. When a button goes away for good, the row that it was in gets it. When the row goes too, such as a line in the cart, go to what comes next with `moveOnTo()`. After "Show more", `useFirstNew` goes to the first new thing. Somebody who has gone elsewhere in the meantime stays there.
- **A button at the end of its range isn't switched off.** It gets `aria-disabled` and does nothing, like the minus in the cart when there is one left.
- **What changes is said out loud.** `Notice` does it for good news and for problems. For anything else, keep a `role="status"` on the page and change its words. When it has to arrive together with its words, put them in `Spoken`. Nobody hears what a page says behind an open window, so `Spoken` waits until that is closed.
- **Choosing isn't sending.** The arrow keys pass every choice of a closed list. If a choice loads another page, wait for a button when somebody uses keys, as `SortSelect` does.
- **Nothing covers the keyboard.** A bar that stays at the bottom of the screen gets the class `bottom-bar`. The page then stops above it, and on a very low screen the bar scrolls along.
- **Headings go down one step at a time**, and lists are real lists. A grid of products takes the level of its headings with `heading`.
- **A photo beside its own name says nothing**, with `alt=""`. A link with only a photo in it gets an `aria-label`.
- **A name starts with the words on the button**, because people who talk to their computer say what they see. Add the rest for screen readers: `Visit stall<span className="sr-only">, {name}</span>`.
- **Colour is never the only sign.** Say it in words, too.

## What the tests check

- `tests/browser/pages.spec.ts` opens the pages at 320, 390 and 1440 pixels and lets [axe](https://github.com/dequelabs/axe-core) look for barriers. 320 pixels is what a laptop shows when somebody makes everything four times as large. A new page goes on that list. Pages that need something to happen first, such as a receipt, a conversation or the page after paying, are checked in the test that leads there, with `findBarriers()`.
- `tests/browser/everyone.spec.ts` shops with only the keyboard. After every press of Tab, something has to have the keyboard, and it may not be covered.

A machine can't judge whether the words make sense, or whether a screen reader says them at a good moment.

## By hand, before a release

Nobody has done this yet. It takes about half an hour, with [NVDA](https://www.nvaccess.org/download/) and Firefox or Chrome on Windows, or with VoiceOver on an iPhone:

1. Search for something, open it, choose a colour and a size, and add it to the cart. Do you hear that it's in there?
2. Change how many you want, and remove something. Do you hear the new number, and what is gone?
3. Check out with a mistake in the email address. Do you hear what is wrong, and are you in the right field?
4. Open an order, return something, and write a review.
5. Do the first three again without the screen reader, with the page at 400%.
