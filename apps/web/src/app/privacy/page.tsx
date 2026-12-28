import { Business, Facts, Words, WordsPage } from "@/components/shop/words-page";
import Link from "@/components/ui/link";
import { BRAND } from "@/lib/brand";
import { describePage } from "@/lib/site";

export const metadata = describePage({ title: "Privacy", description: `What ${BRAND} knows about you, who else sees it, and how long we keep it.`, path: "/privacy" });

export default function PrivacyPage() {
  return (
    <WordsPage
      changed="28 December 2026"
      intro="We keep what we need to sell you something and to get it to you. We don’t sell it to anyone, show no advertising, and don’t follow you to other websites."
      path="/privacy"
      title="Privacy"
    >
      <Words title="What we keep">
        <Facts
          facts={[
            [
              "When you look around",
              "Nothing about you. We count how many visits there are in an hour and which website they came from, and which searches found nothing. We keep these numbers for 400 days, and they don’t say who it was."
            ],
            ["When you put something in your cart", "What is in it. Without an account, we delete your cart 60 days after you last changed it."],
            [
              "When you buy something",
              "Your name, email address and delivery address, your phone number if you give it, and what you bought and paid. We keep orders, because you, the stall and we need them for returns, questions and taxes."
            ],
            [
              "When you have an account",
              "Your name, email address, addresses and phone number, what you saved and which stalls you follow. We can’t read your password, because we only keep a scrambled form of it."
            ],
            [
              "When you write a message or a review",
              "The words, and the photos of a review or a return. Everyone can read a review, under your first name and one letter of your last name. Your browser takes out where a photo was made before it sends it."
            ],
            ["When you ask for an email once something is back", "Your email address and what you’re waiting for, until we’ve sent it, or for a year at most."],
            [
              "When you open a stall",
              "Your application, with your business phone and address, and the account that your money goes to. Old accounts stay with the payouts that went there."
            ],
            [
              "Every time a page asks our server for something",
              "Your network address, the kind of browser and the time go into a log. We use it to find mistakes and to stop attacks. It’s deleted after 7 days."
            ]
          ]}
        />
      </Words>
      <Words title="Who else sees it">
        <Facts
          facts={[
            [
              "The stall you buy from",
              "Your name and what you bought from it. Until your parcel has arrived, it also sees your address and phone number. It doesn’t see your email address or your card."
            ],
            ["Stripe", "Takes your payment. It gets your card details, your email address and what you’re buying. We never see your card number."],
            [
              "The companies whose computers we use",
              "Vercel shows the pages, and Render runs our server. Others keep our database and our photos (Cloudinary), and send our emails (Google). Some of these computers are in other countries."
            ],
            ["The people who help you", "Can look at your orders when you have a question. They need a password and a second code to get in."]
          ]}
        />
        <p>We only give it to somebody else when the law makes us.</p>
      </Words>
      <Words title="Who reads your messages">
        <p>
          You and the stall. We only read a conversation when one of you reports it, or when we have to decide about a return in that order. Every time that one of us does so is
          written down.
        </p>
      </Words>
      <Words title="What stays in your browser">
        <Facts
          facts={[
            ["Two cookies", "One keeps you signed in, for up to 30 days after your last visit. The other remembers which country you want things sent to."],
            ["Notes that only this shop can read", "Who is signed in, the key to your cart, what you saved without an account, the last things you looked at, and what you typed at the checkout until you close the page."]
          ]}
        />
        <p>The shop doesn’t work well without these. There are no others, and none for advertising.</p>
      </Words>
      <Words title="What you can ask us">
        <p>
          You can change your name, phone number and addresses in{" "}
          <Link className="link" href="/dashboard/profile">
            your details
          </Link>
          . You can also close your account there. We then delete your details at once. What you bought and where we sent it stays in our books, and so do your reviews and your
          messages to stalls, all without your name.
        </p>
        <p>
          Write to <Business detail="email" /> if you want to see everything we keep about you, or have a mistake put right. Also write if you want to close an account with a stall,
          or if you bought something without an account. We delete what we can. What the law makes us keep, such as what was sold and for how much, stays.
        </p>
      </Words>
      <Words title="Who is responsible">
        <p>
          <Business detail="name" />, <Business detail="address" />. When we change this page, the date at the top changes too.
        </p>
      </Words>
    </WordsPage>
  );
}
