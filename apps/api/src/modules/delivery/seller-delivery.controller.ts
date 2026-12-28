import { Body, Controller, Get, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { UpdateDeliveryDto } from "./dto/update-delivery.dto";
import { SellerDeliveryService } from "./seller-delivery.service";

@Controller("seller/store/delivery")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerDeliveryController {
  constructor(private readonly delivery: SellerDeliveryService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.delivery.get(user.id);
  }

  @Put()
  replace(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateDeliveryDto) {
    return this.delivery.replace(user.id, dto);
  }
}
