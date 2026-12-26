import type { PublicProductDetail } from "@/lib/public-products";
import { SITE_URL } from "@/lib/site";

/** The price, stock and rating in the form that search engines read. Shoppers don't see it. */
export function ProductData({ product }: { product: PublicProductDetail }) {
  const { averageRating, currency, description, image, images, priceCents, reviewCount, saleEndsOn, slug, stockQuantity, store, title, variants } = product;
  const url = `${SITE_URL}/products/${slug}`;
  const photos = (images.length ? images : [image]).flatMap((photo) => photo?.url ?? []);
  const toOffer = (offer: { priceCents: number; stockQuantity: number }, name?: string) => ({
    "@type": "Offer",
    name,
    price: (offer.priceCents / 100).toFixed(2),
    priceCurrency: currency,
    priceValidUntil: saleEndsOn ?? undefined,
    availability: `https://schema.org/${offer.stockQuantity > 0 && !store.pause ? "InStock" : "OutOfStock"}`,
    url,
    seller: { "@type": "Organization", name: store.name, url: `${SITE_URL}/stalls/${store.slug}` }
  });
  const data = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: title,
    description,
    image: photos,
    url,
    // Google asks for a price for each size or colour, not for a range.
    offers: variants.length ? variants.map((variant) => toOffer(variant, `${title}, ${variant.optionValues.join(", ")}`)) : toOffer({ priceCents, stockQuantity }),
    aggregateRating: reviewCount ? { "@type": "AggregateRating", ratingValue: averageRating, reviewCount } : undefined
  };

  // Sellers write the title and description, so nothing in them may end the script early.
  return <script type="application/ld+json">{JSON.stringify(data).replace(/</g, "\\u003c")}</script>;
}
