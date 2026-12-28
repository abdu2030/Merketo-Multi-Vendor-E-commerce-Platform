import { AskStall } from "@/components/chats/ask-stall";
import { DeliveryFacts } from "@/components/products/delivery-facts";
import { OptionPicker, ProductChoice, ProductPhotos, ProductPrice } from "@/components/products/product-choice";
import { ProductPurchaseActions } from "@/components/products/product-purchase-actions";
import { SaveButton } from "@/components/saved/save-button";
import { StallName } from "@/components/ui/awning";
import { Card, SendBack, Star, Truck } from "@/components/ui/icons";
import Link from "@/components/ui/link";
import { RETURN_DAYS, WHO_PAYS_TO_RETURN } from "@/lib/brand";
import { plural } from "@/lib/format";
import { describePause, type NamedStall, type StallPause } from "@/lib/named-stall";
import type { PublicProductDetail } from "@/lib/public-products";

type SheetProduct = Pick<
  PublicProductDetail,
  "currency" | "description" | "hasSeveralPrices" | "id" | "images" | "oldPriceCents" | "optionNames" | "priceCents" | "saleEndsOn" | "stockQuantity" | "tags" | "title" | "variants"
>;

/** What only a product in the shop has. A seller's preview goes without. */
type Live = Pick<PublicProductDetail, "averageRating" | "delivery" | "reviewCount"> & { country: string; pause: StallPause | null; slug: string };

/** A product the way shoppers see it. The seller's preview uses the same one, so that the two can't grow apart. */
export function ProductSheet({ live, product, store }: { live?: Live; product: SheetProduct; store: NamedStall }) {
  const { currency, description, hasSeveralPrices, id, images, oldPriceCents, optionNames, priceCents, saleEndsOn, stockQuantity, tags, title, variants } = product;
  const Title = live ? "h1" : "h3";

  return (
    <ProductChoice
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] lg:gap-14"
      product={{ currency, hasSeveralPrices, id, oldPriceCents, optionNames, priceCents, saleEndsOn, stockQuantity, title, variants }}
    >
      <div className="relative">
        <ProductPhotos photos={images} title={title} />
        {live ? <SaveButton className="absolute right-0 top-3.5 sm:right-3.5 lg:hidden" product={{ id, title }} /> : null}
      </div>

      <div>
        <div className="flex items-center justify-between gap-4">
          <StallName className="font-medium" store={store} />
          {live ? (
            <Link className="link whitespace-nowrap text-sm" href={`/stalls/${store.slug}`}>
              Visit stall
            </Link>
          ) : null}
        </div>
        <Title className="mt-4 break-words text-3xl lg:text-5xl">{title}</Title>
        <div className="mt-3.5 flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <ProductPrice />
          {live?.reviewCount ? (
            <p className="flex items-baseline gap-1.5">
              <Star className="self-center" size={16} />
              <span className="font-semibold">{live.averageRating.toFixed(1)}</span>
              <a className="ml-1 text-sm underline underline-offset-4" href="#reviews">
                {plural(live.reviewCount, "review")}
              </a>
            </p>
          ) : null}
        </div>
        <p className="mt-4 whitespace-pre-line break-words text-lg">{description}</p>

        <OptionPicker />
        <ProductPurchaseActions isPreview={!live} whyClosed={live?.pause ? describePause(store.name, live.pause) : undefined} />

        <div className="mt-5 grid gap-3 bg-linen px-5 py-[18px]">
          {live?.pause ? null : live ? (
            <DeliveryFacts country={live.country} currency={currency} delivery={live.delivery} stall={store.name} />
          ) : (
            <div className="flex gap-3">
              <Truck size={24} />
              <p>
                <strong className="font-semibold">When it arrives, and what delivery costs</strong>
                <span className="block text-sm text-muted">Each shopper sees this for their own country, from your delivery prices.</span>
              </p>
            </div>
          )}
          <div className="flex gap-3">
            <SendBack size={24} />
            <p>
              <strong className="font-semibold">{RETURN_DAYS} days to return it</strong>
              <span className="block text-sm text-muted">
                {WHO_PAYS_TO_RETURN}{" "}
                <Link className="text-ink underline underline-offset-4" href="/returns">
                  How returns work
                </Link>
              </span>
            </p>
          </div>
          <div className="flex gap-3">
            <Card size={24} />
            <p>
              <strong className="font-semibold">Pay once for every stall</strong>
              <span className="block text-sm text-muted">You pay on Stripe’s secure page. We never see your card number.</span>
            </p>
          </div>
        </div>

        {live ? <AskStall product={{ id, slug: live.slug, title }} stall={store.name} /> : null}

        {tags.length ? (
          <p className="mt-5 text-sm text-muted">
            See more:{" "}
            {tags.map((tag, index) => (
              <span key={tag}>
                {index ? ", " : null}
                {live ? (
                  <Link className="text-ink underline underline-offset-4" href={`/products?q=${encodeURIComponent(tag)}`}>
                    {tag}
                  </Link>
                ) : (
                  <span className="text-ink underline underline-offset-4">{tag}</span>
                )}
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </ProductChoice>
  );
}
