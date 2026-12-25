import { Module } from "@nestjs/common";
import { SellerDashboardController } from "./seller-dashboard.controller";
import { SellerDashboardService } from "./seller-dashboard.service";
import { SellerTodayService } from "./seller-today.service";

@Module({
  controllers: [SellerDashboardController],
  providers: [SellerDashboardService, SellerTodayService]
})
export class SellerDashboardModule {}
