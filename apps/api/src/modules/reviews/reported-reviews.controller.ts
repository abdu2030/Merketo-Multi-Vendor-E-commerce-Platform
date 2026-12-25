import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { OptionalAuthGuard } from "../../common/guards/optional-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { DecideReviewDto, ListReportedReviewsDto, ReportReviewDto } from "./dto/report-review.dto";
import { ReportedReviewsService } from "./reported-reviews.service";

@Controller("reviews/:reviewId/reports")
@UseGuards(OptionalAuthGuard)
export class ReviewReportsController {
  constructor(private readonly reviews: ReportedReviewsService) {}

  @Post()
  @HttpCode(204)
  report(@CurrentUser() user: AuthenticatedUser | undefined, @Param("reviewId", ParseCuidPipe) reviewId: string, @Body() dto: ReportReviewDto) {
    return this.reviews.report(user?.id ?? null, reviewId, dto);
  }
}

@Controller("admin/reviews")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminReviewsController {
  constructor(private readonly reviews: ReportedReviewsService) {}

  @Get()
  list(@Query() query: ListReportedReviewsDto) {
    return this.reviews.list(query);
  }

  @Post(":reviewId/decision")
  @HttpCode(204)
  decide(@CurrentUser() { id }: AuthenticatedUser, @Param("reviewId", ParseCuidPipe) reviewId: string, @Body() dto: DecideReviewDto) {
    return this.reviews.decide(id, reviewId, dto);
  }
}
