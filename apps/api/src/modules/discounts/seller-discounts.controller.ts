import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { DiscountCodesService } from "./discount-codes.service";
import { SaveDiscountCodeDto } from "./dto/save-discount-code.dto";

@Controller("seller/store/discounts")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerDiscountsController {
  constructor(private readonly codes: DiscountCodesService) {}

  @Get()
  async getAll(@CurrentUser() user: AuthenticatedUser) {
    return this.codes.getAll(await this.codes.findStall(user.id));
  }

  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: SaveDiscountCodeDto) {
    return this.codes.create(await this.codes.findStall(user.id), dto, user.id);
  }

  @Put(":id")
  async update(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string, @Body() dto: SaveDiscountCodeDto) {
    return this.codes.update(await this.codes.findStall(user.id), id, dto, user.id);
  }

  @Delete(":id")
  async remove(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string) {
    return this.codes.remove(await this.codes.findStall(user.id), id, user.id);
  }
}
