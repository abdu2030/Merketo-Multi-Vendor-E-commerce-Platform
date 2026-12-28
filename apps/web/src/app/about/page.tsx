import { Business, Words, WordsPage } from "@/components/shop/words-page";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { BRAND, RETURN_DAYS } from "@/lib/brand";
import { describePage } from "@/lib/site";

export const metadata = describePage({ title: "About", description: `What ${BRAND} is, who you buy from, and who to write to.`, path: "/about" });

export default function AboutPage() {
  return (
    <WordsPage
      intro={`${BRAND} is one shop with many stalls. Each stall belongs to somebody who makes or chooses what is on it, and sends it to you.`}
      path="/about"
      title="A market of independent stalls"
    >
      <Photo
        alt="A maker packs an order at a wooden table, with a woven bag, notebooks and a watch beside her"
        className="mb-10 h-[280px] sm:h-[400px] lg:mb-14 lg:h-[560px] [&>img]:object-[50%_12%]"
        isFirst
        sizes="100vw"
        src="/images/marketplace-hero.webp"
      />
      <Words title="Who you buy from">
        <p>
          Every stall has its own awning. You see it on the product, in your cart and on your parcel, so you always know who you’re buying from. The stall packs what you
          buy, and sends it itself.
        </p>
        <p>You can ask a stall anything before you buy, and write to it about your order afterwards.</p>
        <p>
          <Link className="link" href="/stalls">
            See all stalls
          </Link>
        </p>
      </Words>
      <Words title="What we do">
        <p>
          We read every application before a stall can open, and look at every new product before it’s in the shop. You pay us once, for all stalls together. We keep a
          part of the price and send the rest to the stall.
        </p>
        <p>Only somebody who bought a thing can review it. And when a price is crossed out, that is what the thing really cost in the 30 days before.</p>
      </Words>
      <Words title="When something goes wrong">
        <p>
          You have {RETURN_DAYS} days to return what you bought. If you and the stall don’t agree, we look at it and decide.{" "}
          <Link className="link" href="/returns">
            How returns work
          </Link>
        </p>
      </Words>
      <Words title="Who we are">
        <p>
          <Business detail="story" />
        </p>
        <p>
          {BRAND} belongs to <Business detail="name" />, <Business detail="address" />.
        </p>
      </Words>
      <Words title="Write to us">
        <p>For a question about an order, write to the stall first. It knows where your parcel is. You find “Message” on your order.</p>
        <p>
          For everything else, write to <Business detail="email" />.
        </p>
      </Words>
    </WordsPage>
  );
}
