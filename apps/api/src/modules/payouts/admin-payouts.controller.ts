import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { AdminPayoutsService } from "./admin-payouts.service";
import { ListPayoutsDto, PayoutFailedDto, PayoutSentDto } from "./dto/admin-payout.dto";

@Controller("admin/payouts")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminPayoutsController {
  constructor(private readonly payouts: AdminPayoutsService) {}

  @Get()
  list(@Query() query: ListPayoutsDto) {
    return this.payouts.list(query);
  }

  @Post(":id/sent")
  @HttpCode(204)
  markSent(@CurrentUser() admin: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string, @Body() dto: PayoutSentDto) {
    return this.payouts.markSent(admin.id, id, dto);
  }

  @Post(":id/failed")
  @HttpCode(204)
  markFailed(@CurrentUser() admin: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string, @Body() dto: PayoutFailedDto) {
    return this.payouts.markFailed(admin.id, id, dto);
  }
}
