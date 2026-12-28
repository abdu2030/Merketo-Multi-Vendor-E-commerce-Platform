import { Injectable, NotFoundException } from "@nestjs/common";
import { ReviewStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { buildPublicVisibilityWhere } from "../products/products.service";
import { commonFit, describeReview, REVIEWS_ON_A_PAGE, reviewSelect } from "./what-to-review";

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The newest first. Without a page it is version 1 that asks: a visitor can still have it open after the launch,
   * and it breaks without its own names for things. `product` and `reviews` can go when nobody has it open any more.
   */
  async listForProduct(productId: string, askedPage?: number) {
    const page = askedPage ?? 1;
    const product = await this.prisma.product.findFirst({
      where: { ...buildPublicVisibilityWhere(), id: productId },
      select: { averageRating: true, reviewCount: true }
    });

    if (!product) {
      throw new NotFoundException("Product was not found.");
    }

    const where = { productId, status: ReviewStatus.APPROVED };
    const [reviews, fits] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * REVIEWS_ON_A_PAGE,
        // One more than fits, to know whether there is another page.
        take: REVIEWS_ON_A_PAGE + 1,
        select: reviewSelect
      }),
      this.prisma.review.groupBy({ by: ["fit"], where, _count: { _all: true } })
    ]);

    const items = reviews.slice(0, REVIEWS_ON_A_PAGE).map(describeReview);

    return {
      items,
      hasMore: reviews.length > REVIEWS_ON_A_PAGE,
      fit: commonFit(fits.map(({ _count, fit }) => ({ fit, count: _count._all }))),
      ...(askedPage
        ? {}
        : {
            product: { averageRating: Number(product.averageRating), reviewCount: product.reviewCount },
            reviews: items.map((review) => ({ ...review, buyer: { fullName: review.name }, images: review.photos, verifiedPurchase: true }))
          })
    };
  }
}
