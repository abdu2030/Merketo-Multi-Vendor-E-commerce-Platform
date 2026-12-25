import { Body, Controller, Delete, Param, Post, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { OrdersService } from "../orders/orders.service";
import { BuyerReviewsService } from "./buyer-reviews.service";
import { ReviewPhotoDto, WriteReviewDto } from "./dto/write-review.dto";

@Controller("orders/:orderId/reviews")
@UseGuards(JwtAuthGuard)
export class BuyerReviewsController {
  constructor(
    private readonly reviews: BuyerReviewsService,
    private readonly orders: OrdersService
  ) {}

  @Post("photos")
  addPhoto(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Body() { file, itemId }: ReviewPhotoDto) {
    return this.reviews.addPhoto({ id, buyerId }, itemId, file);
  }

  @Post()
  async write(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Body() dto: WriteReviewDto) {
    await this.reviews.write({ id, buyerId }, dto);

    return this.orders.getBuyerOrder(buyerId, id);
  }

  @Delete(":reviewId")
  async remove(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Param("reviewId", ParseCuidPipe) reviewId: string) {
    await this.reviews.remove({ id, buyerId }, reviewId);

    return this.orders.getBuyerOrder(buyerId, id);
  }
}

/** For someone who bought without an account. The key comes from the link in their email. */
@Controller("visitor-orders/:linkKey/reviews")
export class VisitorReviewsController {
  constructor(
    private readonly reviews: BuyerReviewsService,
    private readonly orders: OrdersService
  ) {}

  @Post("photos")
  addPhoto(@Param("linkKey") linkKey: string, @Body() { file, itemId }: ReviewPhotoDto) {
    return this.reviews.addPhoto({ linkKey }, itemId, file);
  }

  @Post()
  async write(@Param("linkKey") linkKey: string, @Body() dto: WriteReviewDto) {
    await this.reviews.write({ linkKey }, dto);

    return this.orders.getVisitorOrder(linkKey);
  }

  @Delete(":reviewId")
  async remove(@Param("linkKey") linkKey: string, @Param("reviewId", ParseCuidPipe) reviewId: string) {
    await this.reviews.remove({ linkKey }, reviewId);

    return this.orders.getVisitorOrder(linkKey);
  }
}
