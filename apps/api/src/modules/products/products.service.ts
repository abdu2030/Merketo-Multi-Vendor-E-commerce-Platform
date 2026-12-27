import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, ProductStatus, SellerStatus } from "@prisma/client";
import { ARRIVAL_LIMITS, arrivesWithin, deliveryTermsSelect, quoteDelivery } from "../delivery/delivery";
import { findCountry } from "../delivery/places";
import { PrismaService } from "../prisma/prisma.service";
import { onNow, priceNow, salesSelect } from "../sale-prices/sale-price";
import { stallNameSelect } from "../stalls/stall-name";
import { pausedWhere, pauseSelect, withPause } from "../stalls/stall-pause";
import { ListProductsQueryDto, ProductSort } from "./dto/list-products-query.dto";
import { isPlainSearch, noteEmptySearch } from "./empty-searches";
import { listChoices } from "./product-filters";
import { correctSpelling, listWords, rateMatch, toSearchWords } from "./search-text";

// Far more than a shopper looks through, and few enough to keep in memory for a moment.
const MOST_RATED = 2000;
const MOST_READ_FOR_WORDS = 5000;
const MOST_READ_FOR_CHOICES = 2000;
const MOST_SUGGESTED_PRODUCTS = 5;
const MOST_SUGGESTED_PLACES = 3;
const MOST_STALL_PRODUCTS = 3;

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async getAll(query: ListProductsQueryDto) {
    validatePriceRange(query);

    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const categoryIds = await this.findCategoryIds(query);
    let found = await this.findPage(query, categoryIds);
    let correctedSearch: string | null = null;

    if (!found.total && query.q?.trim()) {
      const corrected = correctSpelling(query.q, await this.findKnownWords());
      const foundInstead = corrected ? await this.findPage({ ...query, q: corrected }, categoryIds) : found;

      if (foundInstead.total) {
        found = foundInstead;
        correctedSearch = corrected;
      } else if (isPlainSearch(query)) {
        await noteEmptySearch(this.prisma, query.q);
      }
    }

    const { products, total } = found;
    const totalPages = Math.ceil(total / limit);
    const choices = query.withChoices ? await this.findChoices({ ...query, q: correctedSearch ?? query.q }, categoryIds) : undefined;
    const photos = await this.findColourPhotos(products, query.colours);

    return {
      items: products.map((product) => {
        const photo = photos.get(product.id);

        return formatPublicProduct(photo ? { ...product, images: [photo] } : product, product.variants.length > 0);
      }),
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
        sort: query.sort ?? "newest",
        // What was looked for instead, when nothing matched the shopper's own spelling.
        correctedSearch
      },
      ...(choices ? { choices } : {})
    };
  }

  /** A few products, stalls and categories for the words someone is still typing. */
  async suggest(text: string) {
    const nothing = { products: [], stalls: [], categories: [], correctedSearch: null };
    const words = toSearchWords(text);

    if (words.join("").length < 2) {
      return nothing;
    }

    const found = await this.findSuggestions(words);

    if (found) {
      return { ...found, correctedSearch: null };
    }

    const correctedSearch = correctSpelling(text, await this.findKnownWords(), true);
    const foundInstead = correctedSearch ? await this.findSuggestions(toSearchWords(correctedSearch)) : null;

    return foundInstead ? { ...foundInstead, correctedSearch } : nothing;
  }

  /** With a country, it also says what delivery there costs and when it arrives. */
  async getOneBySlug(slug: string, deliverTo?: string) {
    const found = await this.prisma.product.findFirst({
      where: {
        ...buildPublicVisibilityWhere(),
        slug
      },
      select: publicProductDetailSelect
    });

    if (!found) {
      throw new NotFoundException("Product was not found.");
    }

    const { store: { deliveryRates, dispatchDays, ...store }, ...product } = found;

    return {
      ...formatPublicProductDetail({ ...product, store }),
      delivery: deliverTo ? quoteDelivery({ deliveryRates, dispatchDays }, findCountry(deliverTo), priceNow(product).priceCents) : null
    };
  }

  /** In the same order as the ids, without the ones that nobody can buy now. */
  async getManyById(ids: string[]) {
    if (!ids.length) {
      return [];
    }

    const products = await this.prisma.product.findMany({ where: { ...buildOnSaleWhere(), id: { in: ids } }, select: publicProductSelect });

    return products
      .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .map((product) => formatPublicProduct(product, product.variants.length > 0));
  }

  /** The chosen stalls with their newest products. When one has nothing to show, the newest other stall takes its place. */
  async getStalls(ids: string[], count: number, shown = buildPublicVisibilityWhere()) {
    const find = (where: Prisma.StoreWhereInput, take: number) =>
      this.prisma.store.findMany({
        where: { ...where, products: { some: shown } },
        orderBy: { openedAt: "desc" },
        take,
        select: {
          id: true,
          ...stallNameSelect,
          ...pauseSelect,
          description: true,
          bannerUrl: true,
          products: { where: shown, orderBy: { createdAt: "desc" }, take: MOST_STALL_PRODUCTS, select: publicProductSelect }
        }
      });
    const chosen = (await find({ id: { in: ids } }, ids.length)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const others = chosen.length < count ? await find({ id: { notIn: ids } }, count - chosen.length) : [];

    return [...chosen, ...others]
      .map(({ bannerUrl, products, ...stall }) => ({
        ...withPause(stall),
        photoUrl: bannerUrl,
        products: products.map((product) => formatPublicProduct(product, product.variants.length > 0))
      }));
  }

  /** Every stall that the home page can show, by name. */
  listStalls() {
    return this.prisma.store.findMany({
      where: { products: { some: buildOnSaleWhere() } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true }
    });
  }

  private async findSuggestions(words: string[]) {
    const named = { AND: words.map((word) => ({ name: { contains: word, mode: "insensitive" as const } })) };
    const [{ products }, stalls, categories] = await Promise.all([
      // Not in the descriptions: "th" is in nearly all of them.
      this.findBestMatches({ ...buildOnSaleWhere(), AND: matchEveryWord(words, false) }, words, 0, MOST_SUGGESTED_PRODUCTS),
      this.prisma.store.findMany({
        where: { ...named, products: { some: buildPublicVisibilityWhere() } },
        orderBy: { name: "asc" },
        take: MOST_SUGGESTED_PLACES,
        select: stallNameSelect
      }),
      this.prisma.category.findMany({
        where: { ...named, isActive: true },
        orderBy: { name: "asc" },
        take: MOST_SUGGESTED_PLACES,
        select: { name: true, slug: true }
      })
    ]);

    if (!products.length && !stalls.length && !categories.length) {
      return null;
    }

    return {
      products: products.map((product) => ({
        title: product.title,
        slug: product.slug,
        priceCents: priceNow(product).priceCents,
        hasSeveralPrices: product.variants.length > 0,
        currency: product.currency,
        image: product.images[0] ?? null
      })),
      stalls,
      categories
    };
  }

  private async findPage(query: ListProductsQueryDto, categoryIds?: string[]) {
    const where = buildPublicProductWhere(query, categoryIds, await this.findSpellings(query), await this.findStallsInTime(query));
    const take = query.limit ?? 12;
    const skip = ((query.page ?? 1) - 1) * take;
    const words = toSearchWords(query.q ?? "");

    if (query.sort === "relevance" && words.length) {
      return this.findBestMatches(where, words, skip, take);
    }

    if (query.sort === "price_asc" || query.sort === "price_desc") {
      return this.findByPrice(where, query.sort === "price_asc" ? "asc" : "desc", skip, take);
    }

    const [total, products] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        orderBy: buildProductOrderBy(query.sort),
        skip,
        take,
        select: publicProductSelect
      })
    ]);

    return { products, total };
  }

  /** A sale price is in another table, so the database puts both kinds in order, and here they come together. */
  private async findByPrice(where: Prisma.ProductWhereInput, direction: Prisma.SortOrder, skip: number, take: number) {
    const total = await this.prisma.product.count({ where });

    if (skip >= total) {
      return { products: [], total };
    }

    const isOn = onNow();
    const [reduced, usual] = await this.prisma.$transaction([
      this.prisma.productSale.findMany({
        where: { ...isOn, product: where },
        orderBy: [{ priceCents: direction }, { product: { createdAt: "desc" } }],
        take: skip + take,
        select: { priceCents: true, product: { select: { id: true, createdAt: true } } }
      }),
      this.prisma.product.findMany({
        where: { AND: [where, { sales: { none: isOn } }] },
        orderBy: [{ priceCents: direction }, { createdAt: "desc" }],
        take: skip + take,
        select: { id: true, createdAt: true, priceCents: true }
      })
    ]);
    const sign = direction === "asc" ? 1 : -1;
    const ids = [...reduced.map(({ priceCents, product }) => ({ ...product, priceCents })), ...usual]
      .sort((a, b) => sign * (a.priceCents - b.priceCents) || b.createdAt.getTime() - a.createdAt.getTime())
      .slice(skip, skip + take)
      .map(({ id }) => id);

    return { products: await this.findInOrder(where, ids), total };
  }

  private async findInOrder(where: Prisma.ProductWhereInput, ids: string[]) {
    const products = await this.prisma.product.findMany({ where: { ...where, id: { in: ids } }, select: publicProductSelect });

    return products.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }

  private async findBestMatches(where: Prisma.ProductWhereInput, words: string[], skip: number, take: number) {
    const matches = await this.prisma.product.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: MOST_RATED,
      select: { id: true, ...searchedSelect }
    });
    // Sorting keeps equal matches in the order they came, so the newest of them stays first.
    const ids = matches
      .map((match) => ({ id: match.id, rating: rateMatch(words, match) }))
      .sort((a, b) => b.rating - a.rating)
      .slice(skip, skip + take)
      .map(({ id }) => id);

    return { products: await this.findInOrder(where, ids), total: matches.length };
  }

  /** Someone looking for blue sees the blue one, when the seller has said which photo that is. */
  private async findColourPhotos(products: { id: string }[], colours: string[] = []) {
    const spellings = products.length ? (await this.findSpellings({ colours }))?.colours : undefined;
    const variants = spellings
      ? await this.prisma.productVariant.findMany({
          where: { productId: { in: products.map(({ id }) => id) }, optionValues: { hasSome: spellings }, imageId: { not: null } },
          // The first one in stock wins, because later entries replace earlier ones.
          orderBy: [{ sortOrder: "desc" }],
          select: { productId: true, stockQuantity: true, image: { select: publicProductSelect.images.select } }
        })
      : [];

    return new Map(
      variants
        .sort((a, b) => Number(a.stockQuantity > 0) - Number(b.stockQuantity > 0))
        .flatMap(({ image, productId }) => (image ? [[productId, image] as const] : []))
    );
  }

  /** The other filters are left out, so a shopper can still add a second colour after choosing the first. */
  private async findChoices({ deliverTo, q, storeId, storeSlug }: ListProductsQueryDto, categoryIds?: string[]) {
    const products = await this.prisma.product.findMany({
      where: buildPublicProductWhere({ q, storeId, storeSlug } as ListProductsQueryDto, categoryIds),
      orderBy: { createdAt: "desc" },
      take: MOST_READ_FOR_CHOICES,
      select: { optionNames: true, store: { select: { ...stallNameSelect, ...deliveryTermsSelect } }, variants: { select: { optionValues: true } } }
    });
    const country = findCountry(deliverTo ?? "");
    const stalls = [...new Map(products.map(({ store }) => [store.slug, store])).values()];

    return {
      ...listChoices(products),
      arrivesWithin: ARRIVAL_LIMITS.filter((days) => stalls.some((stall) => arrivesWithin(stall, country, days)))
    };
  }

  /** The dates depend on today and on weekends, so the database can't work them out. */
  private async findStallsInTime({ arrivesWithin: days, deliverTo }: ListProductsQueryDto) {
    if (!days) {
      return undefined;
    }

    const country = findCountry(deliverTo ?? "");
    const stalls = await this.prisma.store.findMany({
      where: { ...openStallWhere, deliveryRates: { some: {} } },
      select: { id: true, ...deliveryTermsSelect }
    });

    return stalls.filter((stall) => arrivesWithin(stall, country, days)).map(({ id }) => id);
  }

  /** Sellers write "Blue", "blue" or "BLUE". The database can only look for the exact words, so find out which are used. */
  private async findSpellings({ colours = [], sizes = [] }: Pick<ListProductsQueryDto, "colours" | "sizes">): Promise<Spellings | undefined> {
    const wanted = [...new Set([...colours, ...sizes].map((value) => value.toLowerCase()))];

    if (!wanted.length) {
      return undefined;
    }

    const used = await this.prisma.$queryRaw<{ spelling: string }[]>`
      SELECT DISTINCT spelling FROM product_variants, unnest("optionValues") AS spelling WHERE lower(spelling) IN (${Prisma.join(wanted)})
    `;
    const spell = (values: string[]) =>
      used.map(({ spelling }) => spelling).filter((spelling) => values.some((value) => value.toLowerCase() === spelling.toLowerCase()));

    return { ...(colours.length ? { colours: spell(colours) } : {}), ...(sizes.length ? { sizes: spell(sizes) } : {}) };
  }

  private async findKnownWords() {
    const products = await this.prisma.product.findMany({
      where: buildPublicVisibilityWhere(),
      orderBy: { createdAt: "desc" },
      take: MOST_READ_FOR_WORDS,
      select: searchedSelect
    });

    return listWords(products.flatMap(({ category, store, tags, title }) => [title, ...tags, category.name, store.name]));
  }

  private async findCategoryIds({ categoryId, categorySlug }: ListProductsQueryDto) {
    if (!categoryId && !categorySlug) {
      return undefined;
    }

    const categories = await this.prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, parentId: true, slug: true }
    });
    const chosen = categories.find((category) =>
      (!categoryId || category.id === categoryId) && (!categorySlug || category.slug === categorySlug)
    );

    return chosen ? collectCategoryIds(chosen.id, categories) : [];
  }
}

const searchedSelect = {
  title: true,
  tags: true,
  category: { select: { name: true } },
  store: { select: { name: true } }
} as const;

const publicProductSelect = {
  id: true,
  title: true,
  slug: true,
  description: true,
  priceCents: true,
  sales: salesSelect,
  currency: true,
  stockQuantity: true,
  tags: true,
  averageRating: true,
  reviewCount: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true
    }
  },
  store: {
    select: {
      id: true,
      ...stallNameSelect,
      ...pauseSelect,
      logoUrl: true
    }
  },
  images: {
    orderBy: { sortOrder: "asc" },
    take: 1,
    select: {
      id: true,
      url: true,
      altText: true,
      sortOrder: true
    }
  },
  // One dearer variant is enough to know that the product's price is only where its prices start.
  variants: { where: { priceDeltaCents: { gt: 0 } }, take: 1, select: { id: true } },
  _count: {
    select: {
      variants: true,
      reviews: true
    }
  }
} as const;

const publicProductDetailSelect = {
  ...publicProductSelect,
  store: { select: { ...publicProductSelect.store.select, ...deliveryTermsSelect } },
  optionNames: true,
  images: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      url: true,
      altText: true,
      sortOrder: true
    }
  },
  variants: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      pricedSince: true,
      optionValues: true,
      imageId: true,
      priceDeltaCents: true,
      stockQuantity: true
    }
  }
} as const;

type PublicProduct = Prisma.ProductGetPayload<{ select: typeof publicProductSelect }>;
type PublicProductDetail = Omit<Prisma.ProductGetPayload<{ select: typeof publicProductDetailSelect }>, "store"> & Pick<PublicProduct, "store">;

type Spellings = { colours?: string[]; sizes?: string[] };

/** A stall that shoppers can visit. A new one opens when it has everything it needs. */
export const openStallWhere = {
  openedAt: { not: null },
  status: SellerStatus.APPROVED,
  sellerProfile: {
    status: SellerStatus.APPROVED
  }
} satisfies Prisma.StoreWhereInput;

/** What shoppers can look at. A stall that is closed for a while still shows what it makes. */
export function buildPublicVisibilityWhere(): Prisma.ProductWhereInput {
  return {
    status: ProductStatus.APPROVED,
    category: {
      isActive: true
    },
    store: openStallWhere
  };
}

/** What shoppers can buy, unless it has sold out. */
export function buildOnSaleWhere(): Prisma.ProductWhereInput {
  return { ...buildPublicVisibilityWhere(), store: { ...openStallWhere, NOT: pausedWhere() } };
}

// The set grows while it is read, so every level is reached and a loop still ends.
function collectCategoryIds(rootId: string, categories: { id: string; parentId: string | null }[]) {
  const ids = new Set([rootId]);

  for (const id of ids) {
    for (const category of categories) {
      if (category.parentId === id) {
        ids.add(category.id);
      }
    }
  }

  return [...ids];
}

function buildPublicProductWhere(
  query: ListProductsQueryDto,
  categoryIds?: string[],
  spellings?: Spellings,
  stallsInTime?: string[]
): Prisma.ProductWhereInput {
  const search = query.q?.trim();
  // The database reads these signs as "anything", so searching for "%" would list the whole shop.
  const phrase = search?.replace(/[\\%_]/g, "\\$&");
  const priceCents: Prisma.IntFilter = {};
  const where = buildPublicVisibilityWhere();
  // Someone who asks for one stall, or for what they saved, also sees what is on a break.
  const isLookingAround = !query.storeId && !query.storeSlug && !query.ids;
  const isOn = onNow();

  if (typeof query.minPriceCents !== "undefined") {
    priceCents.gte = query.minPriceCents;
  }

  if (typeof query.maxPriceCents !== "undefined") {
    priceCents.lte = query.maxPriceCents;
  }

  return {
    ...where,
    ...(query.ids ? { id: { in: query.ids } } : {}),
    category: {
      isActive: true,
      ...(categoryIds ? { id: { in: categoryIds } } : {})
    },
    store: {
      ...openStallWhere,
      ...(query.storeId ? { id: query.storeId } : {}),
      ...(query.storeSlug ? { slug: query.storeSlug } : {}),
      ...(query.stalls?.length ? { AND: { slug: { in: query.stalls } } } : {}),
      ...(stallsInTime ? { OR: [{ id: { in: stallsInTime } }] } : {}),
      ...(isLookingAround ? { NOT: pausedWhere() } : {})
    },
    ...(Object.keys(priceCents).length
      ? { AND: { OR: [{ sales: { some: { ...isOn, priceCents } } }, { sales: { none: isOn }, priceCents }] } }
      : {}),
    ...(query.sale ? { sales: { some: isOn } } : {}),
    ...(query.inStock ? { stockQuantity: { gt: 0 } } : {}),
    // One option has to be all of these. A shoe in blue, and in 42 but only in red, isn't a blue 42.
    ...(spellings
      ? {
          variants: {
            some: {
              AND: Object.values(spellings).map((values) => ({ optionValues: { hasSome: values } })),
              ...(query.inStock ? { stockQuantity: { gt: 0 } } : {})
            }
          }
        }
      : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: phrase, mode: "insensitive" } },
            { description: { contains: phrase, mode: "insensitive" } },
            { tags: { has: search.toLowerCase() } },
            { category: { name: { contains: phrase, mode: "insensitive" } } },
            { store: { name: { contains: phrase, mode: "insensitive" } } },
            ...matchEveryWord(toSearchWords(search))
          ]
        }
      : {})
  };
}

/** The words may be in different places: "clay mug" finds a mug from the stall Fern & Clay. */
function matchEveryWord(words: string[], inDescriptions = true): Prisma.ProductWhereInput[] {
  if (!words.length) {
    return [];
  }

  return [
    {
      AND: words.map((word) => ({
        OR: [
          { title: { contains: word, mode: "insensitive" } },
          ...(inDescriptions ? [{ description: { contains: word, mode: "insensitive" as const } }] : []),
          { tags: { hasSome: [word, `${word}s`, `${word}es`] } },
          { category: { name: { contains: word, mode: "insensitive" } } },
          { store: { name: { contains: word, mode: "insensitive" } } }
        ]
      }))
    }
  ];
}

function buildProductOrderBy(sort?: ProductSort): Prisma.ProductOrderByWithRelationInput[] {
  const newestFirst: Prisma.ProductOrderByWithRelationInput = { createdAt: "desc" };

  if (sort === "oldest") {
    return [{ createdAt: "asc" }];
  }

  if (sort === "rating_desc") {
    return [{ averageRating: "desc" }, { reviewCount: "desc" }, newestFirst];
  }

  return [newestFirst];
}

function formatPublicProduct(product: Omit<PublicProduct, "variants">, hasSeveralPrices: boolean) {
  return {
    id: product.id,
    title: product.title,
    slug: product.slug,
    description: product.description,
    ...priceNow(product),
    hasSeveralPrices,
    currency: product.currency,
    stockQuantity: product.stockQuantity,
    tags: product.tags,
    averageRating: Number(product.averageRating),
    reviewCount: product.reviewCount,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    category: product.category,
    store: withPause(product.store),
    image: product.images[0] ?? null,
    counts: {
      variants: product._count.variants,
      reviews: product._count.reviews
    }
  };
}

function formatPublicProductDetail(product: PublicProductDetail) {
  return {
    ...formatPublicProduct(product, product.variants.some((variant) => variant.priceDeltaCents > 0)),
    images: product.images,
    optionNames: product.optionNames,
    variants: product.variants.map(({ pricedSince, priceDeltaCents, ...variant }) => {
      const { oldPriceCents, priceCents } = priceNow(product, { pricedSince, priceDeltaCents });

      return { ...variant, priceCents, oldPriceCents };
    })
  };
}

function validatePriceRange(query: ListProductsQueryDto) {
  if (
    typeof query.minPriceCents !== "undefined" &&
    typeof query.maxPriceCents !== "undefined" &&
    query.minPriceCents > query.maxPriceCents
  ) {
    throw new BadRequestException("Minimum price cannot be greater than maximum price.");
  }
}