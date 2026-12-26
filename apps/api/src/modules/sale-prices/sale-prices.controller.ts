import { Body, Controller, Delete, Get, Param, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { SetSalePriceDto } from "./dto/set-sale-price.dto";
import { SalePricesService } from "./sale-prices.service";

/** Every answer is the whole list, because one sale also says when the next one can start. */
@Controller("seller/store/sale-prices")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SalePricesController {
  constructor(private readonly salePrices: SalePricesService) {}

  @Get()
  getAll(@CurrentUser() user: AuthenticatedUser) {
    return this.salePrices.getAll(user.id);
  }

  @Put(":productId")
  set(@CurrentUser() user: AuthenticatedUser, @Param("productId", ParseCuidPipe) productId: string, @Body() dto: SetSalePriceDto) {
    return this.salePrices.set(user.id, productId, dto);
  }

  @Delete(":productId")
  end(@CurrentUser() user: AuthenticatedUser, @Param("productId", ParseCuidPipe) productId: string) {
    return this.salePrices.end(user.id, productId);
  }
}
