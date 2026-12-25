import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { PageQueryDto } from "../stalls/dto/page-query.dto";
import { CreateReviewDto } from "./dto/create-review.dto";
import { ReviewsService } from "./reviews.service";

@Controller("products/:productId/reviews")
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get()
  listForProduct(@Param("productId", ParseCuidPipe) productId: string, @Query() { page }: PageQueryDto) {
    return this.reviewsService.listForProduct(productId, page);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("productId", ParseCuidPipe) productId: string,
    @Body() dto: CreateReviewDto
  ) {
    return this.reviewsService.createVerifiedPurchaseReview(user.id, productId, dto);
  }
}
