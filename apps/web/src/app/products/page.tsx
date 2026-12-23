import type { Metadata } from "next";
import Link from "next/link";
import { ColourDot, FilterChoices } from "@/components/shop/filter-choices";
import { FilterPanel, SortSelect } from "@/components/shop/filter-panel";
import { ProductGrid } from "@/components/shop/product-card";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Awning, stallColor } from "@/components/ui/awning";
import { Close } from "@/components/ui/icons";
import { Empty } from "@/components/ui/states";
import { Category, getCategories } from "@/lib/categories";
import { plural } from "@/lib/format";
import { getPublicProducts } from "@/lib/public-products";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const metadata: Metadata = { title: "Shop" };

type Params = Record<string, string | string[] | undefined>;

const FILTER_FORM = "filters";
const bestMatch = { value: "relevance", label: "Best match" };
const usualSortOptions = [
  { value: "newest", label: "Newest" },
  { value: "rating_desc", label: "Best reviewed" },
  { value: "price_asc", label: "Lowest price" },
  { value: "price_desc", label: "Highest price" }
];

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const search = read(params.q).trim();
  const categorySlug = read(params.categorySlug);
  const storeSlug = read(params.storeSlug);
  const minPrice = read(params.minPrice);
  const maxPrice = read(params.maxPrice);
  const inStock = read(params.inStock) === "true";
  const stalls = readAll(params.stall);
  const colours = readAll(params.colour);
  const sizes = readAll(params.size);
  const sortOptions = search ? [bestMatch, ...usualSortOptions] : usualSortOptions;
  const sort = sortOptions.some(({ value }) => value === read(params.sort)) ? read(params.sort) : sortOptions[0].value;

  const [productsResult, categoriesResult] = await Promise.allSettled([
    getPublicProducts({
      q: search || undefined,
      categorySlug: categorySlug || undefined,
      storeSlug: storeSlug || undefined,
      minPriceCents: toCents(minPrice),
      maxPriceCents: toCents(maxPrice),
      inStock,
      stalls,
      colours,
      sizes,
      withChoices: true,
      sort,
      page: Math.max(1, Math.floor(Number(read(params.page))) || 1),
      limit: 12
    }),
    getCategories()
  ]);
  const products = productsResult.status === "fulfilled" ? productsResult.value : null;
  const categories = categoriesResult.status === "fulfilled" ? categoriesResult.value : [];
  const category = categories.find(({ slug }) => slug === categorySlug);
  const mainCategory = category?.parentId ? categories.find(({ id }) => id === category.parentId) : category;
  const correctedSearch = products?.meta.correctedSearch;
  const stallName = storeSlug ? await findStallName(storeSlug, products?.items[0]?.store.name) : "";
  const choices = products?.choices ?? { stalls: [], colours: [], sizes: [] };
  const filters = [
    ...stalls.map((slug) => ({ label: choices.stalls.find((stall) => stall.slug === slug)?.name ?? slug, without: [`stall=${slug}`] })),
    ...colours.map((colour) => ({ label: colour, without: [`colour=${colour}`] })),
    ...sizes.map((size) => ({ label: `Size ${size}`, without: [`size=${size}`] })),
    minPrice && { label: `From $${minPrice}`, without: ["minPrice"] },
    maxPrice && { label: `Up to $${maxPrice}`, without: ["maxPrice"] },
    inStock && { label: "In stock", without: ["inStock"] },
    search && storeSlug && { label: `“${search}”`, without: ["q"] },
    category && storeSlug && { label: category.name, without: ["categorySlug"] }
  ].filter((filter) => typeof filter === "object");
  const title = stallName || category?.name || (search ? `Results for “${correctedSearch ?? search}”` : params.sort === "newest" ? "New in" : "Everything");
  const active = storeSlug || search ? undefined : (mainCategory?.slug ?? (params.sort === "newest" ? "new" : maxPrice === "50" ? "gifts" : undefined));

  return (
    <ShopFrame active={active} categories={categories} searchText={storeSlug ? "" : search}>
      {storeSlug ? <Awning color={stallColor(storeSlug)} size="large" /> : null}
      <div className="page pt-5">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link className="py-1 hover:underline" href="/">
            Shop
          </Link>
          {" / "}
          {mainCategory && mainCategory !== category ? (
            <>
              <Link className="py-1 hover:underline" href={`/products?categorySlug=${mainCategory.slug}`}>
                {mainCategory.name}
              </Link>
              {" / "}
            </>
          ) : null}
          {storeSlug ? "Stalls" : title}
        </nav>

        <div className="mb-7 mt-2 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <h1 className={`min-w-0 break-words ${storeSlug ? "text-5xl lg:text-7xl" : "text-4xl lg:text-6xl"}`}>{title}</h1>
          <CategoryChips categories={categories} category={category} mainCategory={mainCategory} params={params} />
        </div>

        <div className="grid gap-6 lg:grid-cols-[230px_1fr] lg:gap-11">
          <FilterPanel count={filters.length}>
            {/* A new form for every address, so that removing a filter also unticks its box. */}
            <form action="/products" id={FILTER_FORM} key={linkWith(params, [])}>
              {(["q", "categorySlug", "storeSlug"] as const).map((name) =>
                read(params[name]) ? <input key={name} name={name} type="hidden" value={read(params[name])} /> : null
              )}
              <fieldset className="border-t border-line py-5">
                <legend className="float-left mb-2.5 w-full font-semibold">Price in dollars</legend>
                <div className="clear-both flex items-center gap-2.5">
                  <input aria-label="Lowest price" className="field h-[42px]" defaultValue={minPrice} inputMode="decimal" name="minPrice" placeholder="From" />
                  <span className="text-muted">to</span>
                  <input aria-label="Highest price" className="field h-[42px]" defaultValue={maxPrice} inputMode="decimal" name="maxPrice" placeholder="Up to" />
                </div>
              </fieldset>
              {storeSlug || (choices.stalls.length < 2 && !stalls.length) ? null : (
                <FilterChoices
                  chosen={stalls}
                  items={choices.stalls.map(({ name, slug }) => ({ label: name, picture: <Awning color={stallColor(slug)} size="small" />, value: slug }))}
                  legend="Stall"
                  name="stall"
                />
              )}
              <FilterChoices
                chosen={colours}
                items={choices.colours.map((colour) => ({ label: colour, picture: <ColourDot name={colour} />, value: colour }))}
                legend="Colour"
                name="colour"
              />
              <FilterChoices asChips chosen={sizes} items={choices.sizes.map((size) => ({ label: size, value: size }))} legend="Size" name="size" />
              <fieldset className="border-t border-line py-5">
                <legend className="float-left mb-1 w-full font-semibold">Availability</legend>
                <label className="clear-both flex h-9 w-fit items-center gap-2.5">
                  <input className="tick" defaultChecked={inStock} name="inStock" type="checkbox" value="true" />
                  In stock
                </label>
              </fieldset>
              <button className="btn btn-outline btn-small w-full" type="submit">
                Show products
              </button>
            </form>
          </FilterPanel>

          <section aria-label="Products" className="min-w-0">
            {correctedSearch ? (
              <p className="mb-3">
                Nothing matches “{search}”, so here is what we found for <strong>“{correctedSearch}”</strong>.
              </p>
            ) : null}
            {products ? (
              <div className="mb-5 flex min-h-[42px] flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  <p className="font-semibold">{plural(products.meta.total, "piece")}</p>
                  {filters.map(({ label, without }) => (
                    <Link className="flex min-h-9 items-center gap-1.5 text-sm" href={linkWith(params, without)} key={without[0]}>
                      <span className="border-b-[1.5px] border-ink">{label}</span>
                      <Close className="text-muted" size={15} />
                      <span className="sr-only">Remove this filter</span>
                    </Link>
                  ))}
                  {filters.length > 1 ? (
                    <Link className="flex min-h-9 items-center text-sm text-muted hover:underline" href={linkWith(params, filters.flatMap(({ without }) => without))}>
                      Clear all
                    </Link>
                  ) : null}
                </div>
                <SortSelect form={FILTER_FORM} options={sortOptions} value={sort} />
              </div>
            ) : null}

            {!products ? (
              <Empty action={<Link className="btn" href={linkWith(params, [])}>Try again</Link>} title="We couldn’t load the products">
                Check your connection, wait a minute, then try again.
              </Empty>
            ) : products.items.length ? (
              <ProductGrid className="sm:grid-cols-3" products={products.items} />
            ) : (
              <Empty
                action={
                  filters.length ? (
                    <Link className="btn" href={linkWith(params, filters.flatMap(({ without }) => without))}>
                      Clear the filters
                    </Link>
                  ) : (
                    <Link className="btn" href="/products">
                      See everything
                    </Link>
                  )
                }
                title={search ? `Nothing matches “${search}”` : filters.length ? "Nothing matches these filters" : "Nothing on sale here yet"}
              >
                {search ? "Check the spelling, or try a simpler word such as “mug” or “shoes”." : "New pieces go on sale all the time, so look again soon."}
              </Empty>
            )}

            {products && products.meta.totalPages > 1 ? (
              <nav aria-label="Pages" className="mt-12 flex items-center justify-between gap-4 border-t border-line pt-6">
                {products.meta.hasPreviousPage ? (
                  <Link className="btn btn-outline btn-small" href={linkWith(params, ["page"], { page: String(products.meta.page - 1) })} rel="prev">
                    Previous
                  </Link>
                ) : (
                  <span className="w-24" />
                )}
                <span className="text-muted">
                  Page {products.meta.page} of {products.meta.totalPages}
                </span>
                {products.meta.hasNextPage ? (
                  <Link className="btn btn-outline btn-small" href={linkWith(params, ["page"], { page: String(products.meta.page + 1) })} rel="next">
                    Next
                  </Link>
                ) : (
                  <span className="w-24" />
                )}
              </nav>
            ) : null}
          </section>
        </div>
      </div>
    </ShopFrame>
  );
}

function CategoryChips({
  categories,
  category,
  mainCategory,
  params
}: {
  categories: Category[];
  category?: Category;
  mainCategory?: Category;
  params: Params;
}) {
  const chips = categories.filter(({ parentId }) => parentId === (mainCategory?.id ?? null));

  if (!chips.length) {
    return null;
  }

  return (
    <nav aria-label="Categories" className="-mx-4 flex max-w-[100vw] gap-2.5 overflow-x-auto px-4 pb-1 lg:mx-0 lg:max-w-[62%] lg:flex-wrap lg:justify-end lg:overflow-visible lg:px-0 lg:pb-0">
      <Link
        aria-current={category === mainCategory ? "page" : undefined}
        className="chip"
        href={linkWith(params, ["categorySlug", "page"], mainCategory ? { categorySlug: mainCategory.slug } : {})}
      >
        All
      </Link>
      {chips.map((chip) => (
        <Link
          aria-current={chip.id === category?.id ? "page" : undefined}
          className="chip"
          href={linkWith(params, ["categorySlug", "page"], { categorySlug: chip.slug })}
          key={chip.id}
        >
          {chip.name}
        </Link>
      ))}
    </nav>
  );
}

/** Filters can hide every product, so ask for one without them to learn whose stall this is. */
async function findStallName(storeSlug: string, known?: string) {
  if (known) {
    return known;
  }

  const result = await getPublicProducts({ storeSlug, limit: 1 }).catch(() => null);

  return result?.items[0]?.store.name ?? "This stall";
}

function read(value: string | string[] | undefined) {
  return readAll(value)[0] ?? "";
}

function readAll(value: string | string[] | undefined) {
  return [value ?? []].flat().filter(Boolean);
}

function toCents(value: string) {
  const amount = Number(value.trim() || NaN);

  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : undefined;
}

/** The same list with some choices changed, such as without "size" or only without "size=42". Any change goes back to the first page. */
function linkWith(params: Params, without: string[], changes: Record<string, string> = {}) {
  const next = new URLSearchParams();

  for (const key of Object.keys(params)) {
    if (without.includes(key) || (key === "page" && without.length)) {
      continue;
    }

    for (const value of readAll(params[key])) {
      if (!without.includes(`${key}=${value}`)) {
        next.append(key, value);
      }
    }
  }

  for (const [key, value] of Object.entries(changes)) {
    next.set(key, value);
  }

  return next.size ? `/products?${next}` : "/products";
}
