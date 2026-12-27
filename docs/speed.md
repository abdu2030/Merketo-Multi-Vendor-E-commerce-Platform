# Speed

The main thing on a page should be there within 2.5 seconds on a mid-range phone, and nothing should jump after that. 2.5 seconds is also what Google [calls good](https://web.dev/articles/lcp) for the largest thing on the screen.

## Measured

On 27 December 2026, with Chrome acting like a phone: 390 points wide, a processor 4 times slower than this computer's, 1.6 Mbit/s and 150 ms to the server. The shop ran on the same computer, with photos of 1,600 points and a stand-in for Cloudinary. The version before and the new one opened each page 8 times, in turns. These are the middle values.

| Page | Main thing there, before | Now | Photos before | Now |
| --- | --- | --- | --- | --- |
| Home | 3.2 s | 2.9 s | 1,231 kB | 159 kB |
| All products | 7.8 s | 2.7 s | 2,030 kB | 185 kB |
| A product | 4.6 s | 2.8 s | 1,328 kB | 156 kB |
| A stall | 4.4 s | 2.7 s | 388 kB | 49 kB |
| Checkout, empty cart | 4.0 s | 4.0 s | none | none |

So the goal is close, but not proven. Other programs kept the computer busy, and single times differed by more than a second. When it was quieter, the same four pages with photos took 1.3 to 2.3 s. Only a real phone and the real servers can settle it, see "Before the launch".

The home page's code went from 160 to 152 kB. The plan said 130, but Next.js and React alone are about 134, and every page needs them. What is ours went from 26 to 18 kB. Photos and text don't wait for the code.

## What keeps it fast

- **Photos in fitting sizes.** `lib/photo-sizes.ts` lists the sizes a browser can choose from. Cloudinary makes a size when someone first asks for it, in the smallest format that the browser knows. Our own photos have their smaller files beside them in `public/images`.
- **The first photos first.** Give a `Photo` that people see before they scroll `isFirst`, and give a wide one its `sizes`. All others wait until someone comes near.
- **Long lists and rare things later.** The names of all countries come after the page, except at checkout, which asks for one. The header of the error page only comes when there is an error.
- **Room for what is still loading.** The part between header and footer is at least a screen tall, and titles are there from the start.
- **The web server near the API.** Making a page takes several questions to the API. The API is in Oregon (`render.yaml`), so `apps/web/vercel.json` puts the web server there too. Move both together.

`tests/browser/fast.spec.ts` watches the first four, with a limit on the code of each page. When a page goes over its limit, first find out what came along. It is often one large module that the page only needs later.

## Good to know

- Cloudinary counts each new size and format of a photo once. Its free plan [has 25 credits a month](https://cloudinary.com/pricing). One credit pays for [1,000 new ones](https://cloudinary.com/documentation/developer_onboarding_faq_credits), and credits also pay for storage and traffic. A photo has 5 sizes at most, and the main photo of the home page and the photos in reviews have up to 5 more. Most are never asked for.
- A photo that moves, such as a GIF, shows its first picture. Movement beside words makes them hard to read, and nobody could stop it.
- Render's free plan stops the API after [15 minutes without visitors](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts), and the next one waits about a minute. No change to the pages can hide that. A paid plan doesn't stop.

## Before the launch

1. Upload a photo for a product and a moving GIF for a stall, and check on a phone that both show. If Cloudinary refuses, look at ["Strict transformations"](https://cloudinary.com/documentation/control_access_to_media) in its security settings. It has to be off, or the shop's address has to be one of the allowed referral domains.
2. Open the home page on a phone that uses mobile data.
3. A few weeks later, look at "Core Web Vitals" in Google Search Console. It shows what real visitors wait.
