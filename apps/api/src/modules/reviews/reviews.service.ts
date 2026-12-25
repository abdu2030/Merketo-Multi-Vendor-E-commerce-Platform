import { Injectable, NotFoundException } from "@nestjs/common";
import { ReviewStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { buildPublicVisibilityWhere } from "../products/products.service";
import { commonFit, describeReview, REVIEWS_ON_A_PAGE, reviewSelect } from "./what-to-review";

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The newest first. */
  async listForProduct(productId: string, page = 1) {
    if (!(await this.prisma.product.count({ where: { ...buildPublicVisibilityWhere(), id: productId } }))) {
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

    return {
      items: reviews.slice(0, REVIEWS_ON_A_PAGE).map(describeReview),
      hasMore: reviews.length > REVIEWS_ON_A_PAGE,
      fit: commonFit(fits.map(({ _count, fit }) => ({ fit, count: _count._all })))
    };
  }
}
