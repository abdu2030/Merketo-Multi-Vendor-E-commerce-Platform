import { Controller, Get, Param, Query } from "@nestjs/common";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { PageQueryDto } from "../stalls/dto/page-query.dto";
import { ReviewsService } from "./reviews.service";

@Controller("products/:productId/reviews")
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get()
  listForProduct(@Param("productId", ParseCuidPipe) productId: string, @Query() { page }: PageQueryDto) {
    return this.reviewsService.listForProduct(productId, page);
  }
}
