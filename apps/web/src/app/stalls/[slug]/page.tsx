import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { WhatBuyersSay } from "@/components/reviews/what-buyers-say";
import { FollowButton } from "@/components/shop/follow-button";
import { DeliverTo } from "@/components/shop/deliver-to";
import { PageLinks } from "@/components/shop/page-links";
import { ProductGrid } from "@/components/shop/product-card";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Awning, stallColor } from "@/components/ui/awning";
import { Search } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { Empty, Notice } from "@/components/ui/states";
import { RETURN_DAYS, WHO_PAYS_TO_RETURN } from "@/lib/brand";
import { getCategories } from "@/lib/categories";
import { getDeliverTo } from "@/lib/deliver-to-server";
import { formatDate, formatDays, formatMoney, plural } from "@/lib/format";
import { describePause } from "@/lib/named-stall";
import { placeName } from "@/lib/places";
import { getPublicProducts } from "@/lib/public-products";
import { getStallReviews } from "@/lib/reviews";
import { describePage } from "@/lib/site";
import { getStall, StallDetail } from "@/lib/stalls";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type Params = Record<string, string | string[] | undefined>;
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Params> };

const PIECES_ON_A_PAGE = 12;

// The title and the page ask for the same stall, so ask the API once.
const findStall = cache(async (slug: string) => (await getStall(slug, await getDeliverTo())) ?? notFound());

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { description, name, photoUrl, slug } = await findStall((await params).slug);
  const latest = photoUrl ? null : await getPublicProducts({ storeSlug: slug, sort: "newest", page: 1, limit: PIECES_ON_A_PAGE }).catch(() => null);

  return describePage({ title: name, description, path: `/stalls/${slug}`, photo: photoUrl ?? latest?.items[0]?.image?.url });
}

export default async function StallPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const query = await searchParams;
  const search = read(query.q).trim();
  const categorySlug = search ? "" : read(query.category);
  const page = Math.max(1, Math.floor(Number(read(query.page))) || 1);
  const [country, stall, products, reviews, categories] = await Promise.all([
    getDeliverTo(),
    findStall(slug),
    getPublicProducts({
      storeSlug: slug,
      categorySlug: categorySlug || undefined,
      q: search || undefined,
      sort: search ? "relevance" : "newest",
      page,
      limit: PIECES_ON_A_PAGE
    }).catch(() => null),
    getStallReviews(slug).catch(() => null),
    getCategories().catch(() => undefined)
  ]);
  const hrefFor = (changes: Record<string, string>) => {
    const next = new URLSearchParams(Object.entries(changes).filter(([, value]) => value));

    return `/stalls/${slug}${next.size ? `?${next}` : ""}`;
  };

  return (
    <ShopFrame active="stalls" categories={categories}>
      <Awning color={stallColor(stall)} size="large" />
      <div className="page">
        <StallHeader stall={stall} />

        <div className="mt-10 flex flex-wrap items-end justify-between gap-x-10 border-b border-line lg:mt-14" id="pieces">
          <nav aria-label="In this stall" className="-mx-4 flex max-w-[100vw] gap-7 overflow-x-auto px-4 lg:mx-0 lg:gap-8 lg:px-0">
            <Tab href={hrefFor({})} isCurrent={!categorySlug && !search}>
              All pieces
            </Tab>
            {stall.categories.length > 1
              ? stall.categories.map((category) => (
                  <Tab href={hrefFor({ category: category.slug })} isCurrent={categorySlug === category.slug} key={category.slug}>
                    {category.name}
                  </Tab>
                ))
              : null}
            <Tab href="#reviews">Reviews</Tab>
            <Tab href="#about">About</Tab>
          </nav>
          <form action={`/stalls/${slug}#pieces`} aria-label="This stall" className="relative w-full pb-3 pt-3 sm:w-64 lg:pt-0" role="search">
            <Search className="pointer-events-none absolute left-3 top-[34px] -translate-y-1/2 text-muted lg:top-[22px]" size={18} />
            <input aria-label="Search this stall" className="field h-11 pl-10" defaultValue={search} key={search} name="q" placeholder="Search this stall" type="search" />
          </form>
        </div>

        <section aria-label="Products" className="pt-7">
          {products && search ? (
            <p className="mb-6">
              <strong className="font-semibold">{plural(products.meta.total, "piece")}</strong> for “{products.meta.correctedSearch ?? search}”.{" "}
              <Link className="link" href={hrefFor({})} scroll={false}>
                See all pieces
              </Link>
            </p>
          ) : null}
          {!products ? (
            <Empty action={<Link className="btn" href={hrefFor({ category: categorySlug, q: search })}>Try again</Link>} title="We couldn’t load the products">
              Check your connection, wait a minute, then try again.
            </Empty>
          ) : products.items.length ? (
            <ProductGrid className="sm:grid-cols-3 lg:grid-cols-4" heading="h2" isFirst={!stall.photoUrl} products={products.items} />
          ) : (
            <Empty
              action={
                <Link className="btn" href={stall.categories.length ? hrefFor({}) : "/stalls"}>
                  {stall.categories.length ? "See all pieces" : "See the other stalls"}
                </Link>
              }
              title={search ? `Nothing here matches “${search}”` : "Nothing on sale here right now"}
            >
              {search ? "Check the spelling, or try a simpler word such as “mug” or “shoes”." : "New pieces go on sale all the time, so look again soon."}
            </Empty>
          )}
          {products ? (
            <PageLinks
              hrefFor={(other) => `${hrefFor({ category: categorySlug, q: search, page: String(other) })}#pieces`}
              page={products.meta.page}
              totalPages={products.meta.totalPages}
            />
          ) : null}
          {products && products.meta.totalPages > 1 && !stall.pause ? (
            <Link className="link mt-6 inline-block" href={`/products?stall=${slug}`}>
              Filter these by price, colour or size
            </Link>
          ) : null}
        </section>

        <section className="mt-14 border-t border-line pt-10 lg:mt-[72px]" id="reviews">
          <WhatBuyersSay
            about={{ stallSlug: slug }}
            averageRating={stall.averageRating}
            empty="No reviews yet. If you buy something here, yours could be the first."
            first={reviews}
            key={slug}
            reviewCount={stall.reviewCount}
            stall={stall.name}
          />
        </section>
        <About country={country} stall={stall} />
      </div>
    </ShopFrame>
  );
}

function StallHeader({ stall: { averageRating, description, dispatchDays, id, name, pause, photoUrl, reviewCount } }: { stall: StallDetail }) {
  return (
    <header className={`grid gap-8 pt-7 lg:gap-14 lg:pt-5 ${photoUrl ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,640px)]" : ""}`}>
      <div className="lg:pt-8">
        <h1 className="break-words text-5xl lg:text-7xl">{name}</h1>
        {pause ? (
          <Notice className="mt-5 max-w-xl" tone="note">
            {describePause(name, pause)} You can look around, but you can’t buy anything until it’s back.
          </Notice>
        ) : null}
        <p className="mt-4 max-w-xl whitespace-pre-line break-words text-lg">{description}</p>
        <FollowButton key={id} stallId={id} />
        <dl className="mt-8 flex flex-wrap gap-x-12 gap-y-5">
          {reviewCount ? <Fact label={reviewCount === 1 ? "from 1 review" : `from ${plural(reviewCount, "review")}`} value={averageRating.toFixed(1)} /> : null}
          {dispatchDays ? <Fact label="to send your order" value={dispatchDays === 1 ? "1 working day" : `Up to ${dispatchDays} days`} /> : null}
          <Fact label="to return" value={`${RETURN_DAYS} days`} />
        </dl>
      </div>
      {photoUrl ? (
        <Photo
          alt={`A photo from ${name}`}
          className="order-first aspect-[3/2] lg:order-none lg:aspect-[7/5]"
          isFirst
          sizes="(min-width: 1024px) 50vw, 100vw"
          src={photoUrl}
        />
      ) : null}
    </header>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="figure text-2xl">{value}</dd>
    </div>
  );
}

function Tab({ children, href, isCurrent }: { children: string; href: string; isCurrent?: boolean }) {
  return (
    <Link
      aria-current={isCurrent ? "page" : undefined}
      className={`flex h-12 flex-none items-center whitespace-nowrap border-b-[3px] pt-[3px] font-medium hover:border-ink focus-visible:-outline-offset-2 ${isCurrent ? "border-green" : "border-transparent"}`}
      href={href}
      // Choosing a category only changes the products, so the page stays where it is.
      scroll={href.startsWith("#")}
    >
      {children}
    </Link>
  );
}

function About({ country, stall: { delivery, deliveryNote, description, name, openedAt, pause, returnsNote, story } }: { country: string; stall: StallDetail }) {
  return (
    <section className="mt-14 grid gap-6 border-t border-line pt-10 lg:mt-[72px] lg:grid-cols-[300px_1fr] lg:gap-14" id="about">
      <div>
        <h2 className="break-words text-4xl">About {name}</h2>
        <p className="mt-3 text-muted">Open since {formatDate(openedAt)}</p>
      </div>
      <div>
        <p className="max-w-2xl whitespace-pre-line break-words text-lg">{story ?? description}</p>
        <div className="mt-8 grid gap-x-9 gap-y-7 sm:grid-cols-2">
          <div>
            <h3 className="text-xl">Delivery</h3>
            <p className="mt-2 whitespace-pre-line break-words">
              {[describeDelivery(delivery, country, !pause), deliveryNote].filter(Boolean).join(" ")}
            </p>
            <p className="mt-1 text-sm">
              Deliver to <DeliverTo className="py-1.5" country={country} name={placeName(country)} />
            </p>
          </div>
          <div>
            <h3 className="text-xl">Returns</h3>
            <p className="mt-2 whitespace-pre-line break-words">
              You have {RETURN_DAYS} days to return what you bought.{returnsNote ? ` ${returnsNote}` : ""}
            </p>
            <p className="mt-1 text-sm">
              {WHO_PAYS_TO_RETURN}{" "}
              <Link className="link" href="/returns">
                How returns work
              </Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function describeDelivery({ arrivesFrom, arrivesTo, delivers, freeFromCents, priceCents }: StallDetail["delivery"], country: string, isOpen: boolean) {
  if (!delivers) {
    return `This stall doesn’t deliver to ${placeName(country)}.`;
  }

  if (!arrivesFrom || !arrivesTo) {
    return "Delivery is free. The stall packs and sends your parcel.";
  }

  const price = priceCents ? `Delivery to ${placeName(country)} costs ${formatMoney(priceCents, "USD")}` : `Delivery to ${placeName(country)} is free`;
  const free = priceCents && freeFromCents ? `, and nothing when you spend ${formatMoney(freeFromCents, "USD")}` : "";

  return `${price}${free}.${isOpen ? ` Order today and it arrives ${formatDays(arrivesFrom, arrivesTo)}.` : ""}`;
}

function read(value: string | string[] | undefined) {
  return [value ?? []].flat()[0] ?? "";
}
