import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { ListSellerReviewsDto, ReplyDto } from "./dto/seller-reviews.dto";
import { SellerReviewsService } from "./seller-reviews.service";

@Controller("seller/reviews")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerReviewsController {
  constructor(private readonly reviews: SellerReviewsService) {}

  @Get()
  list(@CurrentUser() { id }: AuthenticatedUser, @Query() query: ListSellerReviewsDto) {
    return this.reviews.list(id, query);
  }

  @Post(":reviewId/reply")
  @HttpCode(204)
  reply(@CurrentUser() { id }: AuthenticatedUser, @Param("reviewId", ParseCuidPipe) reviewId: string, @Body() { text }: ReplyDto) {
    return this.reviews.reply(id, reviewId, text);
  }

  @Delete(":reviewId/reply")
  @HttpCode(204)
  removeReply(@CurrentUser() { id }: AuthenticatedUser, @Param("reviewId", ParseCuidPipe) reviewId: string) {
    return this.reviews.removeReply(id, reviewId);
  }
}
