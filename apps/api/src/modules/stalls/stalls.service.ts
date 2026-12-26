import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, ProductStatus, ReviewStatus } from "@prisma/client";
import { deliveryTermsSelect, quoteDelivery } from "../delivery/delivery";
import { findCountry } from "../delivery/places";
import { PrismaService } from "../prisma/prisma.service";
import { ProductsService, buildPublicVisibilityWhere, openStallWhere } from "../products/products.service";
import { describeReview, REVIEWS_ON_A_PAGE, reviewSelect } from "../reviews/what-to-review";
import { stallNameSelect } from "./stall-name";
import { pauseSelect, withPause } from "./stall-pause";

const STALLS_ON_A_PAGE = 12;

/** What shoppers see of a stall. The seller's phone number, email and application stay out of it. */
@Injectable()
export class StallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService
  ) {}

  /** Every stall with something on sale, the newest first. */
  async getAll(page = 1) {
    const where: Prisma.StoreWhereInput = { products: { some: buildPublicVisibilityWhere() } };
    const [total, stores] = await this.prisma.$transaction([
      this.prisma.store.count({ where }),
      this.prisma.store.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * STALLS_ON_A_PAGE,
        take: STALLS_ON_A_PAGE,
        select: { id: true }
      })
    ]);

    return {
      items: await this.products.getStalls(stores.map(({ id }) => id), 0),
      meta: { page, total, totalPages: Math.ceil(total / STALLS_ON_A_PAGE) }
    };
  }

  /** With a country, it also says what delivery there costs and when it arrives. */
  async getOne(slug: string, deliverTo?: string) {
    const { bannerUrl, createdAt, deliveryRates, sellerProfile, ...store } = await this.findOpenStall(slug);
    const [reviews, categories] = await Promise.all([
      this.prisma.review.aggregate({ where: reviewsOf(store.id), _avg: { rating: true }, _count: { rating: true } }),
      this.prisma.category.findMany({
        where: { products: { some: { ...buildPublicVisibilityWhere(), storeId: store.id } } },
        orderBy: { name: "asc" },
        select: { name: true, slug: true }
      })
    ]);
    const story = sellerProfile.bio?.trim();

    return {
      ...withPause(store),
      // Every seller starts with the same words in both, taken from their application.
      story: story && story !== store.description.trim() ? story : null,
      photoUrl: bannerUrl,
      openedAt: createdAt,
      delivery: deliverTo ? quoteDelivery({ deliveryRates, dispatchDays: store.dispatchDays }, findCountry(deliverTo), 0) : null,
      averageRating: Number((reviews._avg.rating ?? 0).toFixed(2)),
      reviewCount: reviews._count.rating,
      categories
    };
  }

  async getReviews(slug: string, page = 1) {
    const { id } = await this.findOpenStall(slug);
    const reviews = await this.prisma.review.findMany({
      where: reviewsOf(id),
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * REVIEWS_ON_A_PAGE,
      // One more than fits, to know whether there is another page.
      take: REVIEWS_ON_A_PAGE + 1,
      select: { ...reviewSelect, product: { select: { title: true, slug: true, status: true, category: { select: { isActive: true } } } } }
    });

    return {
      items: reviews.slice(0, REVIEWS_ON_A_PAGE).map(({ product, ...review }) => ({
        ...describeReview(review),
        // A product that isn't on sale has no page to open, and its new title may not have been checked yet.
        product: product.status === ProductStatus.APPROVED && product.category.isActive ? { title: product.title, slug: product.slug } : null
      })),
      hasMore: reviews.length > REVIEWS_ON_A_PAGE
    };
  }

  private async findOpenStall(slug: string) {
    const store = await this.prisma.store.findFirst({
      where: { ...openStallWhere, slug },
      select: {
        id: true,
        ...stallNameSelect,
        ...pauseSelect,
        description: true,
        bannerUrl: true,
        deliveryNote: true,
        returnsNote: true,
        ...deliveryTermsSelect,
        createdAt: true,
        sellerProfile: { select: { bio: true } }
      }
    });

    if (!store) {
      throw new NotFoundException("Stall was not found.");
    }

    return store;
  }
}

/** Also those of products that have gone, so a stall can't lose a bad review by hiding what it was about. */
export function reviewsOf(storeId: string): Prisma.ReviewWhereInput {
  return { status: ReviewStatus.APPROVED, product: { storeId } };
}
