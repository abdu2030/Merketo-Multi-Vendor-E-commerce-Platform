import Link from "next/link";
import { ProductGrid } from "@/components/shop/product-card";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Awning, stallColor } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { Empty } from "@/components/ui/states";
import { getCategories } from "@/lib/categories";
import { BRAND } from "@/lib/brand";
import { PublicProduct, getPublicProducts } from "@/lib/public-products";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default async function HomePage() {
  const [newestResult, lovedResult, categoriesResult] = await Promise.allSettled([
    getPublicProducts({ sort: "newest", limit: 24 }),
    getPublicProducts({ sort: "rating_desc", limit: 8 }),
    getCategories()
  ]);
  const newest = newestResult.status === "fulfilled" ? newestResult.value.items : [];
  const loved = lovedResult.status === "fulfilled" ? lovedResult.value.items : [];
  const categories = categoriesResult.status === "fulfilled" ? categoriesResult.value : undefined;
  const justIn = newest.slice(0, 4);
  const secondLook = loved.filter((product) => !justIn.some(({ id }) => id === product.id)).slice(0, 4);
  const stalls = groupByStall(newest).filter(({ length }) => length > 1).slice(0, 3);

  return (
    <ShopFrame categories={categories}>
      <Awning />
      <div className="lg:page lg:pt-6">
        <section className="grid pt-3 lg:min-h-[600px] lg:grid-cols-[1fr_440px] lg:pt-0">
          <Photo
            alt="A maker wrapping an order in green paper on a wooden workbench, beside a striped tote, a blue tumbler and an ochre notebook"
            className="h-[300px] sm:h-[420px] lg:h-auto [&>img]:object-[74%_50%] lg:[&>img]:object-[40%_50%]"
            eager
            src="/images/marketplace-hero.webp"
          />
          <div className="on-dark flex flex-col justify-between gap-6 bg-green px-4 py-7 text-paper sm:px-6 lg:px-10 lg:py-11">
            <h1 className="text-[2.375rem] leading-[1.05] lg:text-7xl">Everything here has a maker.</h1>
            <div>
              <p className="max-w-xl text-lg">
                Ceramics, textiles, fashion and everyday goods from independent stalls. Fill one cart from as many as you like and
                pay once.
              </p>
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

      <div className="page">
        <SectionHead href="/products?sort=newest" link="See all new in" title="New on the stalls" />
        {justIn.length ? (
          <ProductGrid products={justIn} />
        ) : newestResult.status === "rejected" ? (
          <Empty action={<Link className="btn" href="/">Try again</Link>} title="We couldn’t load the stalls">
            Check your connection, wait a minute, then try again.
          </Empty>
        ) : (
          <Empty action={<Link className="btn" href="/dashboard/seller/apply">Open a stall</Link>} title="The first stalls are still setting up">
            Come back soon, or open one yourself.
          </Empty>
        )}

        {stalls.length > 1 ? (
          <>
            <SectionHead href="/products" link="See everything" title="Stalls with something new" />
            <div className={`grid gap-x-6 gap-y-12 sm:grid-cols-2 ${stalls.length > 2 ? "lg:grid-cols-3" : ""}`}>
              {stalls.map((products) => (
                <Stall key={products[0].store.id} products={products} />
              ))}
            </div>
          </>
        ) : null}

        <section className="mt-16 grid bg-marigold lg:mt-[88px] lg:grid-cols-2">
          <div className="flex flex-col justify-between gap-8 px-4 py-8 sm:px-8 lg:p-12">
            <h2 className="text-5xl lg:text-6xl">Good gifts under $50</h2>
            <div>
              <p className="max-w-md text-lg">Small pieces from every stall. Everything on the list is in stock.</p>
              <Link className="btn mt-6 bg-ink hover:bg-green" href="/products?maxPrice=50&inStock=true">
                Shop the list
              </Link>
            </div>
          </div>
          <Photo
            alt="Running shoes, blue headphones, a potted plant, a green throw, a watch and an ochre notebook laid out on a table"
            className="h-[280px] sm:h-[400px] lg:h-[500px]"
            src="/images/catalog-collection.webp"
          />
        </section>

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
    </ShopFrame>
  );
}

function SectionHead({ href, link, title }: { href: string; link: string; title: string }) {
  return (
    <div className="mb-6 mt-14 flex items-end justify-between gap-6 lg:mt-[72px]">
      <h2 className="text-2xl sm:text-4xl">{title}</h2>
      <Link className="link whitespace-nowrap text-sm sm:text-base" href={href}>
        {link}
      </Link>
    </div>
  );
}

function Stall({ products }: { products: PublicProduct[] }) {
  const { store } = products[0];
  const [first, ...others] = products;
  const more = others.slice(0, 2);

  return (
    <section>
      <Photo alt={first.image?.altText ?? first.title} className="aspect-[4/3]" src={first.image?.url} />
      <Awning color={stallColor(store.slug)} />
      <div className="mt-3.5 flex items-baseline justify-between gap-4">
        <h3 className="min-w-0 truncate text-2xl">{store.name}</h3>
        <Link aria-label={`Visit ${store.name}`} className="link whitespace-nowrap" href={`/products?storeSlug=${store.slug}`}>
          Visit stall
        </Link>
      </div>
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
  const stalls = new Map<string, PublicProduct[]>();

  for (const product of products) {
    stalls.set(product.store.id, [...(stalls.get(product.store.id) ?? []), product]);
  }

  return [...stalls.values()];
}
