import Link from "next/link";
import { CollectionPanel } from "@/components/home/collection";
import { Scene, SceneProducts } from "@/components/home/scene";
import { ProductGrid } from "@/components/shop/product-card";
import { Awning, stallColor } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { Empty } from "@/components/ui/states";
import { BRAND } from "@/lib/brand";
import { Home, HomeShelves, HomeStall, usualScene } from "@/lib/home-page";
import type { PublicProduct } from "@/lib/public-products";

const LONG_TITLE = 32;

/** The home page, for shoppers and for the preview. Whatever the marketplace team hasn't chosen keeps its usual look. */
export function HomeView({
  collectionsPath = "/collections",
  home,
  shelves: { loved, newest }
}: {
  collectionsPath?: string;
  home: Home | null;
  shelves: HomeShelves;
}) {
  const justIn = newest?.slice(0, 4) ?? [];
  const secondLook = (loved ?? []).filter((product) => !justIn.some(({ id }) => id === product.id)).slice(0, 4);
  const chosenStalls = home?.stalls ?? [];
  const busyStalls = groupByStall(newest ?? []).filter(({ products }) => products.length > 1).slice(0, 3);
  const stalls = chosenStalls.length ? chosenStalls : busyStalls.length > 1 ? busyStalls : [];
  const collections = home?.collections ?? [];
  const title = home?.scene.title || usualScene.title;
  const tags = home?.scene.tags ?? [];

  return (
    <>
      <Awning />
      <div className="lg:page lg:pt-6">
        <section className="grid pt-3 lg:min-h-[600px] lg:grid-cols-[1fr_440px] lg:pt-0">
          <Scene photo={home?.scene.photo ?? null} tags={tags} />
          <div className="on-dark flex min-w-0 flex-col justify-between gap-6 bg-green px-4 py-7 text-paper sm:px-6 lg:px-10 lg:py-11">
            <h1 className={`break-words text-[2.375rem] leading-[1.05] ${title.length > LONG_TITLE ? "lg:text-6xl" : "lg:text-7xl"}`}>{title}</h1>
            <div>
              <p className="max-w-xl text-lg">{home?.scene.text || usualScene.text}</p>
              <div className="mt-6 flex flex-wrap items-center gap-6">
                <Link className="btn btn-marigold" href="/products?sort=newest">
                  Shop new in
                </Link>
                <Link className="link" href="/products">
                  See everything
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
      <SceneProducts tags={tags} />

      <div className="page">
        <SectionHead href="/products?sort=newest" link="See all new in" title="New on the stalls" />
        {justIn.length ? (
          <ProductGrid products={justIn} />
        ) : newest ? (
          <Empty action={<Link className="btn" href="/dashboard/seller/apply">Open a stall</Link>} title="The first stalls are still setting up">
            Come back soon, or open one yourself.
          </Empty>
        ) : (
          <Empty action={<Link className="btn" href="/">Try again</Link>} title="We couldn’t load the stalls">
            Check your connection, wait a minute, then try again.
          </Empty>
        )}

        {stalls.length ? (
          <>
            <SectionHead href="/products" link="See everything" title={chosenStalls.length ? "This week’s stalls" : "Stalls with something new"} />
            <div className={`grid gap-x-6 gap-y-12 sm:grid-cols-2 ${stalls.length > 2 ? "lg:grid-cols-3" : ""}`}>
              {stalls.map((stall) => (
                <Stall key={stall.id} stall={stall} />
              ))}
            </div>
          </>
        ) : null}

        {collections.map(({ photo, products, slug, text, title: name, total }) =>
          photo ? (
            <CollectionPanel className="mt-16 lg:mt-[88px]" key={slug} photo={photo} text={text} title={<PanelTitle>{name}</PanelTitle>}>
              <PanelLink href={`${collectionsPath}/${slug}`} />
            </CollectionPanel>
          ) : (
            <section key={slug}>
              <SectionHead
                href={`${collectionsPath}/${slug}`}
                link={total > products.length ? `See all ${total}` : "See the list"}
                text={text}
                title={name}
              />
              <ProductGrid products={products} />
            </section>
          )
        )}
        {collections.length ? null : (
          <CollectionPanel
            className="mt-16 lg:mt-[88px]"
            photo={{
              url: "/images/catalog-collection.webp",
              alt: "Running shoes, blue headphones, a potted plant, a green throw, a watch and an ochre notebook laid out on a table"
            }}
            text="Small pieces from every stall. Everything on the list is in stock."
            title={<PanelTitle>Good gifts under $50</PanelTitle>}
          >
            <PanelLink href="/products?maxPrice=50&inStock=true" />
          </CollectionPanel>
        )}

        {secondLook.length ? (
          <>
            <SectionHead href="/products?sort=rating_desc" link="See the best reviewed" title="Worth a second look" />
            <ProductGrid products={secondLook} />
          </>
        ) : null}

        <section className="mt-16 grid gap-6 border-t border-line pt-10 lg:mt-[88px] lg:grid-cols-[1fr_2fr] lg:gap-14">
          <h2 className="text-4xl">How {BRAND} works</h2>
          <div className="grid gap-6 sm:grid-cols-2">
            <p>
              <strong className="font-semibold">Every stall is checked first.</strong> We read each application and look at every
              product before it goes on sale.
            </p>
            <p>
              <strong className="font-semibold">One cart, one payment.</strong> Buy from several stalls at once. Each one packs and
              sends its own parcel, and you can follow them all from your orders.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}

function SectionHead({ href, link, text, title }: { href: string; link: string; text?: string; title: string }) {
  return (
    <div className="mb-6 mt-14 flex items-end justify-between gap-6 lg:mt-[72px]">
      <div className="min-w-0">
        <h2 className="break-words text-2xl sm:text-4xl">{title}</h2>
        {text ? <p className="mt-2 max-w-2xl text-muted">{text}</p> : null}
      </div>
      <Link className="link whitespace-nowrap text-sm sm:text-base" href={href}>
        {link}
      </Link>
    </div>
  );
}

function PanelTitle({ children }: { children: string }) {
  return <h2 className="break-words text-5xl lg:text-6xl">{children}</h2>;
}

function PanelLink({ href }: { href: string }) {
  return (
    <Link className="btn mt-6 bg-ink hover:bg-green" href={href}>
      Shop the list
    </Link>
  );
}

function Stall({ stall: { description, name, products, slug } }: { stall: HomeStall }) {
  const [first, ...others] = products;
  const more = others.slice(0, 2);

  return (
    <section>
      <Photo alt={first.image?.altText ?? first.title} className="aspect-[4/3]" src={first.image?.url} />
      <Awning color={stallColor(slug)} />
      <div className="mt-3.5 flex items-baseline justify-between gap-4">
        <h3 className="min-w-0 truncate text-2xl">{name}</h3>
        <Link aria-label={`Visit ${name}`} className="link whitespace-nowrap" href={`/products?storeSlug=${slug}`}>
          Visit stall
        </Link>
      </div>
      {description ? <p className="mt-1 line-clamp-2 text-muted">{description}</p> : null}
      <div className={`mt-4 grid gap-3 ${more.length > 1 ? "grid-cols-2" : ""}`}>
        {more.map((product) => (
          <Link href={`/products/${product.slug}`} key={product.id}>
            <Photo alt={product.image?.altText ?? product.title} className={more.length > 1 ? "aspect-square" : "aspect-[2/1]"} src={product.image?.url} />
          </Link>
        ))}
      </div>
    </section>
  );
}

function groupByStall(products: PublicProduct[]) {
  const stalls = new Map<string, HomeStall>();

  for (const product of products) {
    const stall = stalls.get(product.store.id) ?? { ...product.store, products: [] };

    stall.products.push(product);
    stalls.set(stall.id, stall);
  }

  return [...stalls.values()];
}
