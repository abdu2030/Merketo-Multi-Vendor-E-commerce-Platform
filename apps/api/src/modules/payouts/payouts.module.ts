import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { PrismaModule } from "../prisma/prisma.module";
import { StallOpeningModule } from "../stalls/stall-opening.module";
import { AdminPayoutsController } from "./admin-payouts.controller";
import { AdminPayoutsService } from "./admin-payouts.service";
import { PayoutAccountsService } from "./payout-accounts.service";
import { PayoutMaker } from "./payout-maker.service";
import { PayoutsService } from "./payouts.service";
import { SellerPayoutsController } from "./seller-payouts.controller";

@Module({
  imports: [AuditLogsModule, PrismaModule, StallOpeningModule],
  controllers: [AdminPayoutsController, SellerPayoutsController],
  providers: [AdminPayoutsService, PayoutAccountsService, PayoutMaker, PayoutsService],
  exports: [PayoutsService]
})
export class PayoutsModule {}
