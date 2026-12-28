import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { PrismaModule } from "../prisma/prisma.module";
import { RefundSender } from "./refund-sender.service";
import { RefundSweeper } from "./refund-sweeper.service";
import { AdminRefundsController, SellerRefundsController, StuckPaymentsController } from "./refunds.controller";
import { RefundsService } from "./refunds.service";
import { StuckPaymentsService } from "./stuck-payments.service";

@Module({
  imports: [AuditLogsModule, PrismaModule],
  controllers: [AdminRefundsController, SellerRefundsController, StuckPaymentsController],
  providers: [RefundSender, RefundSweeper, RefundsService, StuckPaymentsService],
  exports: [RefundsService]
})
export class RefundsModule {}
