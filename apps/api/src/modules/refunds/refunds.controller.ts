import { Body, Controller, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { GiveBackDto } from "./dto/refund.dto";
import { RefundsService } from "./refunds.service";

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
