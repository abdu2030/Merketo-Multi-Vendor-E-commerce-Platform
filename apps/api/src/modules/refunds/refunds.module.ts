import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { PrismaModule } from "../prisma/prisma.module";
import { RefundSender } from "./refund-sender.service";
import { RefundSweeper } from "./refund-sweeper.service";
import { AdminRefundsController, SellerRefundsController } from "./refunds.controller";
import { RefundsService } from "./refunds.service";

@Module({
  imports: [AuditLogsModule, PrismaModule],
  controllers: [AdminRefundsController, SellerRefundsController],
  providers: [RefundSender, RefundSweeper, RefundsService],
  exports: [RefundsService]
})
export class RefundsModule {}
