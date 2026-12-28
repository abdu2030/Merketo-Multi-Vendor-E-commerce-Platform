import { FeeWords } from "@/components/sellers/fee-words";
import { Business, Words, WordsPage } from "@/components/shop/words-page";
import Link from "@/components/ui/link";
import { BRAND, RETURN_DAYS } from "@/lib/brand";
import { getFees } from "@/lib/fees";
import { describePage } from "@/lib/site";

export const metadata = describePage({ title: "Terms", description: `What you can expect from ${BRAND} and its stalls, and what we expect from you.`, path: "/terms" });

// The fee on this page is the one that counts now.
export const dynamic = "force-dynamic";

export default async function TermsPage() {
  const fees = await getFees().catch(() => null);

  return (
    <WordsPage
      changed="28 December 2026"
      intro={`What you can expect from ${BRAND} and its stalls, and what we expect from you. By buying or selling here, you agree to it.`}
      path="/terms"
      title="Terms"
    >
      <Words title="Who is who">
        <p>
          {BRAND} is run by <Business detail="name" />, <Business detail="address" />. We run the shop, take the payments and help when something goes wrong.
        </p>
        <p>The things in the shop belong to the stalls. When you buy something, you buy it from the stall whose name is on it, and that stall sends it to you.</p>
      </Words>
      <Words title="Buying">
        <p>
          You see the whole price before you pay, with delivery and any tax. Prices are in US dollars. You need to be old enough to buy things yourself where you live.
        </p>
        <p>
          While you pay, we keep your things aside for 30 minutes. You pay by card on Stripe’s secure page. Your order is made once your payment has arrived, and we email you then. If we can’t make the order after all,
          for example because the last one was just sold, you get all your money back.
        </p>
        <p>
          The stall promises the days when your parcel should arrive. You have {RETURN_DAYS} days to return what you bought, and you get your money back when it never comes.{" "}
          <Link className="link" href="/returns">
            How returns work
          </Link>
        </p>
      </Words>
      <Words title="Your account">
        <p>
          You can buy without an account. If you make one, use your own name and email address, and keep your password to yourself. Tell us when you think that somebody else
          is using it.
        </p>
      </Words>
      <Words title="Reviews and messages">
        <p>
          Write what you really think, about what you really bought. Don’t insult anyone, and don’t share other people’s details. Only add photos that you made yourself, or may
          use. Pay on {BRAND} and not in another way, or we can’t help you when something goes wrong.
        </p>
        <p>
          Everyone can report a review, and you and the stall can report your conversation. We look at it, and can take down a review or close a conversation. We tell you why.
        </p>
      </Words>
      <Words title="Selling">
        <p>
          We read every application and check every new product, and can say no. You need to be allowed to sell what you sell, and you pay the taxes on what you earn. Stolen
          or copied things, and things that are against the law or dangerous, can’t be sold here.
        </p>
        <p>When you sell something, you:</p>
        <ul className="grid list-disc gap-2 pl-5">
          <li>show and describe it as it is, with photos that you may use,</li>
          <li>send it within the days that you promised, and say so with its tracking number,</li>
          <li>answer a return within 3 days, and pay its postage when the mistake is yours,</li>
          <li>use a buyer’s name and address for their order, and for nothing else.</li>
        </ul>
        <p>
          If you don’t answer a return, or if you and the buyer don’t agree, we decide. We can then give the buyer their money back from what we owe you.
        </p>
      </Words>
      <Words title="Fees and payouts">
        <p>{fees ? <FeeWords fees={fees} /> : "We keep a part of the price when something sells, and nothing of what buyers pay for delivery. You see how much before you apply, and next to your payouts."}</p>
        <p>
          The fee for a sale is the one on the day that it was sold. When we change it, that only counts for later sales, and we tell you first. You pay for your own discount
          codes, and we pay for ours.
        </p>
        <p>
          An order is ready to be paid 7 days after all of it has arrived, unless a return is still open. Every Friday, we add up what is ready and send it to your account. What goes
          back to a buyer later comes off your next payout. Tax that buyers pay isn’t part of it.
        </p>
      </Words>
      <Words title="When we close something">
        <p>
          We can take a product out of the shop, or close a stall, when it breaks these terms or the law, or lets buyers down. We tell the seller why. Its payouts
          wait until everything with its buyers is settled.
        </p>
      </Words>
      <Words title="What we answer for">
        <p>
          We answer for our own work: the shop, the payments and what we decide. The stall answers for what it sells, and for what it promised about it. We do our best to keep the
          shop open and free of mistakes, but we can’t promise that it always is.
        </p>
      </Words>
      <Words title="Law and changes">
        <p>The law of Ethiopia counts for these terms. If the law where you live protects you better as a buyer, you keep that protection.</p>
        <p>
          We can change these terms, and then the date at the top changes too. What was agreed for an order stays as it was when you bought it. Questions go to <Business detail="email" />.
        </p>
      </Words>
    </WordsPage>
  );
}
