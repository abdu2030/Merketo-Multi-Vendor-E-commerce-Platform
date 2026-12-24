import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { CodeOwner, DiscountCodesService } from "./discount-codes.service";
import { SaveDiscountCodeDto } from "./dto/save-discount-code.dto";

const marketplace: CodeOwner = { storeId: null };

@Controller("admin/discounts")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminDiscountsController {
  constructor(private readonly codes: DiscountCodesService) {}

  @Get()
  getAll() {
    return this.codes.getAll(marketplace);
  }

  @Post()
  create(@CurrentUser() admin: AuthenticatedUser, @Body() dto: SaveDiscountCodeDto) {
    return this.codes.create(marketplace, dto, admin.id);
  }

  @Put(":id")
  update(@CurrentUser() admin: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string, @Body() dto: SaveDiscountCodeDto) {
    return this.codes.update(marketplace, id, dto, admin.id);
  }

  @Delete(":id")
  remove(@CurrentUser() admin: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string) {
    return this.codes.remove(marketplace, id, admin.id);
  }
}
