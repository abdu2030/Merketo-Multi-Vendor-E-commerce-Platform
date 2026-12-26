import { Module } from "@nestjs/common";
import { PayoutsModule } from "../payouts/payouts.module";
import { SellerDashboardController } from "./seller-dashboard.controller";
import { SellerDashboardService } from "./seller-dashboard.service";
import { SellerTodayService } from "./seller-today.service";

@Module({
  imports: [PayoutsModule],
  controllers: [SellerDashboardController],
  providers: [SellerDashboardService, SellerTodayService]
})
export class SellerDashboardModule {}
