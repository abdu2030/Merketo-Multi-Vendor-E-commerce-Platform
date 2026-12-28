import { Module } from "@nestjs/common";
import { AdminReportsController } from "./admin-reports.controller";
import { OldRecordsCleaner } from "./old-records-cleaner.service";
import { ReportsService } from "./reports.service";

@Module({
  controllers: [AdminReportsController],
  providers: [OldRecordsCleaner, ReportsService]
})
export class ReportsModule {}
