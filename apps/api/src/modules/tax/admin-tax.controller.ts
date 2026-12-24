import { Body, Controller, Get, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { UpdateTaxDto } from "./dto/update-tax.dto";
import { TaxRatesService } from "./tax-rates.service";

@Controller("admin/tax")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminTaxController {
  constructor(private readonly rates: TaxRatesService) {}

  @Get()
  get() {
    return this.rates.get();
  }

  @Put()
  replace(@CurrentUser() admin: AuthenticatedUser, @Body() dto: UpdateTaxDto) {
    return this.rates.replace(admin.id, dto);
  }
}
