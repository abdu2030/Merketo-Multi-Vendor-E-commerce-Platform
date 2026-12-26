import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { PrismaModule } from "../prisma/prisma.module";
import { PayoutAccountsService } from "./payout-accounts.service";
import { PayoutMaker } from "./payout-maker.service";
import { SellerPayoutsController } from "./seller-payouts.controller";

@Module({
  imports: [AuditLogsModule, PrismaModule],
  controllers: [SellerPayoutsController],
  providers: [PayoutAccountsService, PayoutMaker]
})
export class PayoutsModule {}
