import { Body, Controller, Get, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { PayoutAccountDto } from "./dto/payout-account.dto";
import { PayoutAccountsService } from "./payout-accounts.service";

@Controller("seller/payouts")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerPayoutsController {
  constructor(private readonly accounts: PayoutAccountsService) {}

  @Get("account")
  getAccount(@CurrentUser() user: AuthenticatedUser) {
    return this.accounts.get(user.id);
  }

  @Put("account")
  changeAccount(@CurrentUser() user: AuthenticatedUser, @Body() dto: PayoutAccountDto) {
    return this.accounts.change(user.id, dto);
  }
}
