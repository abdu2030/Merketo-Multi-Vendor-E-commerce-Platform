import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { PageQueryDto } from "../stalls/dto/page-query.dto";
import { AdminGiveBackDto, GiveBackDto, SettleRefundDto } from "./dto/refund.dto";
import { RefundsService } from "./refunds.service";
import { StuckPaymentsService } from "./stuck-payments.service";

@Controller("seller/orders")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerRefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Post(":orderId/refunds")
  @HttpCode(204)
  giveBack(@CurrentUser() user: AuthenticatedUser, @Param("orderId", ParseCuidPipe) orderId: string, @Body() dto: GiveBackDto) {
    return this.refunds.giveBackAsSeller(user.id, orderId, dto);
  }
}

@Controller("admin/orders")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminRefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Post(":orderId/refunds")
  @HttpCode(204)
  giveBack(@CurrentUser() admin: AuthenticatedUser, @Param("orderId", ParseCuidPipe) orderId: string, @Body() { storeId, ...choice }: AdminGiveBackDto) {
    return this.refunds.giveBack("ADMIN", { orderId, storeId, actorUserId: admin.id }, choice);
  }

  @Post(":orderId/refunds/:refundId/settle")
  @HttpCode(204)
  settle(
    @CurrentUser() admin: AuthenticatedUser,
    @Param("orderId", ParseCuidPipe) orderId: string,
    @Param("refundId", ParseCuidPipe) refundId: string,
    @Body() { how }: SettleRefundDto
  ) {
    return this.refunds.settle(orderId, refundId, admin.id, how);
  }
}

@Controller("admin/stuck-payments")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class StuckPaymentsController {
  constructor(private readonly payments: StuckPaymentsService) {}

  @Get()
  list(@Query() { page }: PageQueryDto) {
    return this.payments.list(page);
  }

  @Post(":id/settle")
  @HttpCode(204)
  settle(@CurrentUser() admin: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string) {
    return this.payments.settle(admin.id, id);
  }
}
