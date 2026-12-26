import { Body, Controller, Delete, Get, Patch, Put, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { PauseStallDto } from "./dto/pause-stall.dto";
import { SellerTodayQueryDto } from "./dto/seller-today-query.dto";
import { UpdateStoreSettingsDto } from "./dto/update-store-settings.dto";
import { SellerDashboardService } from "./seller-dashboard.service";
import { SellerPauseService } from "./seller-pause.service";
import { SellerTodayService } from "./seller-today.service";

@Controller("seller")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerDashboardController {
  constructor(
    private readonly sellerDashboardService: SellerDashboardService,
    private readonly sellerPauseService: SellerPauseService,
    private readonly sellerTodayService: SellerTodayService
  ) {}

  @Get("dashboard")
  getDashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.sellerDashboardService.getDashboard(user.id);
  }

  @Get("today")
  getToday(@CurrentUser() user: AuthenticatedUser, @Query() { timeZone }: SellerTodayQueryDto) {
    return this.sellerTodayService.getToday(user.id, timeZone);
  }

  @Get("store/settings")
  getStoreSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.sellerDashboardService.getStoreSettings(user.id);
  }

  @Patch("store/settings")
  updateStoreSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateStoreSettingsDto
  ) {
    return this.sellerDashboardService.updateStoreSettings(user.id, dto);
  }

  @Put("store/pause")
  pauseStall(@CurrentUser() user: AuthenticatedUser, @Body() dto: PauseStallDto) {
    return this.sellerPauseService.pause(user.id, dto);
  }

  @Delete("store/pause")
  openStall(@CurrentUser() user: AuthenticatedUser) {
    return this.sellerPauseService.open(user.id);
  }
}
