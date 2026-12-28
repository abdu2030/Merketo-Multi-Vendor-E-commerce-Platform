import { Facts, Words, WordsPage } from "@/components/shop/words-page";
import { HOW_LONG_BANKS_TAKE } from "@/components/orders/refund-list";
import Link from "@/components/ui/link";
import { BRAND, RETURN_DAYS } from "@/lib/brand";
import { describePage } from "@/lib/site";

export const metadata = describePage({
  title: "Returns",
  description: `You have ${RETURN_DAYS} days to return something. How it works, who pays the postage, and when you get your money.`,
  path: "/returns"
});

export default function ReturnsPage() {
  return (
    <WordsPage
      changed="28 December 2026"
      intro={`You have ${RETURN_DAYS} days after something arrives to return it, whatever the reason. This is the same for every stall.`}
      path="/returns"
      title="Returns and refunds"
    >
      <Words title="How to return something">
        <ol className="grid list-decimal gap-3 pl-5">
          <li>
            Open your order. It’s in{" "}
            <Link className="link" href="/dashboard/orders">
              your orders
            </Link>
            , or behind the link in our emails if you bought without an account. Lost the email?{" "}
            <Link className="link" href="/track">
              Get the link again
            </Link>
            .
          </li>
          <li>Press “Return something”, and choose what goes back and why. You can add a note and up to 4 photos.</li>
          <li>The stall answers within 3 days, and tells you where to send it. Don’t send anything before that.</li>
          <li>Send it within 14 days, and say on your order that you did.</li>
          <li>When the stall has it, you get your money back the same way you paid. {HOW_LONG_BANKS_TAKE}</li>
        </ol>
      </Words>
      <Words title="Who pays">
        <Facts
          facts={[
            ["It’s damaged, not what the page showed, or the wrong thing", "The stall pays the postage. If you keep nothing from that stall, you also get back what you paid for the delivery."],
            ["It doesn’t fit, or you changed your mind", "You pay the postage. You don’t get back what you paid for the delivery."]
          ]}
        />
      </Words>
      <Words title="What you get back">
        <p>What you really paid for it, with the tax, and after any discount. You see the amount before you ask.</p>
        <p>A stall can give back less when something comes back used or broken. If you think that’s wrong, ask us to look at it.</p>
      </Words>
      <Words title="When it never arrives">
        <p>
          Your order shows the days when each parcel should arrive. From the day after the last one, you can press “It hasn’t arrived”. The stall then gives you your money
          back, or tells you where your parcel is. There is nothing to send, and you get the delivery back too if you keep nothing else from that stall.
        </p>
      </Words>
      <Words title="Before it’s sent">
        <p>
          You can cancel everything that a stall hasn’t sent yet, from your order and without a reason. You get all the money for it back, with the delivery if that stall
          has sent nothing.
        </p>
      </Words>
      <Words title="When you and the stall don’t agree">
        <p>
          If a stall says no, or gives back less than your order showed, press “Ask {BRAND} to look at it”. We read what you two wrote to each other about that order, look at the
          photos, and decide. If a stall doesn’t answer within 3 days, we look at it without being asked.
        </p>
      </Words>
      <Words title="Your other rights">
        <p>The law where you live may give you more than this page does. Nothing here takes that away.</p>
      </Words>
    </WordsPage>
  );
}
