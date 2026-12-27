import { Module } from "@nestjs/common";
import { AdminDashboardController, AdminWorkController } from "./admin-dashboard.controller";
import { AdminDashboardService } from "./admin-dashboard.service";
import { AdminWorkService } from "./admin-work.service";

@Module({
  controllers: [AdminDashboardController, AdminWorkController],
  providers: [AdminDashboardService, AdminWorkService]
})
export class AdminDashboardModule {}
