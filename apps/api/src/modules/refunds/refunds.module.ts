import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RefundSender } from "./refund-sender.service";
import { RefundSweeper } from "./refund-sweeper.service";

@Module({
  imports: [PrismaModule],
  providers: [RefundSender, RefundSweeper]
})
export class RefundsModule {}
