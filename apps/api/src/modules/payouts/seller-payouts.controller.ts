import { Body, Controller, Get, Param, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { PayoutAccountDto } from "./dto/payout-account.dto";
import { PayoutAccountsService } from "./payout-accounts.service";
import { PayoutsService } from "./payouts.service";

@Controller("seller/payouts")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerPayoutsController {
  constructor(
    private readonly accounts: PayoutAccountsService,
    private readonly payouts: PayoutsService
  ) {}

  @Get()
  getAll(@CurrentUser() user: AuthenticatedUser) {
    return this.payouts.getAll(user.id);
  }

  @Get("account")
  getAccount(@CurrentUser() user: AuthenticatedUser) {
    return this.accounts.get(user.id);
  }

  @Put("account")
  changeAccount(@CurrentUser() user: AuthenticatedUser, @Body() dto: PayoutAccountDto) {
    return this.accounts.change(user.id, dto);
  }

  @Get(":id")
  getOne(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string) {
    return this.payouts.getOne(user.id, id);
  }
}
