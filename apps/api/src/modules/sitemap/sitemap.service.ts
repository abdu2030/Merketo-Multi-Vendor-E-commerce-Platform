import { Injectable } from "@nestjs/common";
import { HomePageService } from "../home-page/home-page.service";
import { PrismaService } from "../prisma/prisma.service";
import { buildOnSaleWhere, buildPublicVisibilityWhere } from "../products/products.service";

// Search engines read at most 50,000 addresses from one sitemap.
const MOST_PRODUCTS = 40_000;
const MOST_STALLS = 5_000;

@Injectable()
export class SitemapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly homePage: HomePageService
  ) {}

  /** Everything that has a page of its own and that shoppers can open now. Categories only when there is something in them to buy. */
  async getAll() {
    const visible = buildPublicVisibilityWhere();
    const select = { slug: true, updatedAt: true } as const;
    const [products, stalls, categories, home] = await Promise.all([
      this.prisma.product.findMany({ where: visible, orderBy: { createdAt: "desc" }, take: MOST_PRODUCTS, select }),
      this.prisma.store.findMany({ where: { products: { some: visible } }, orderBy: { createdAt: "desc" }, take: MOST_STALLS, select }),
      this.prisma.category.findMany({
        where: { isActive: true },
        select: { id: true, parentId: true, slug: true, _count: { select: { products: { where: buildOnSaleWhere() } } } }
      }),
      this.homePage.getPublished()
    ]);

    return {
      products,
      stalls,
      categories: withoutEmpty(categories),
      collections: (home?.collections ?? []).map(({ slug }) => ({ slug }))
    };
  }
}

type CountedCategory = { id: string; parentId: string | null; slug: string; _count: { products: number } };

/** A main category also shows what is in the categories below it. */
function withoutEmpty(categories: CountedCategory[]) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const filled = new Set<CountedCategory>();

  for (const category of categories) {
    let current = category._count.products > 0 ? category : undefined;

    while (current && !filled.has(current)) {
      filled.add(current);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }

  return [...filled].map(({ slug }) => ({ slug }));
}
