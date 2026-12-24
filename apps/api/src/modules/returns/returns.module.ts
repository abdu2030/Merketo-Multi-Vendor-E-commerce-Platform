import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { CloudinaryModule } from "../cloudinary/cloudinary.module";
import { OrdersModule } from "../orders/orders.module";
import { PrismaModule } from "../prisma/prisma.module";
import { AdminReturnsController, BuyerReturnsController, SellerReturnsController, VisitorReturnsController } from "./returns.controller";
import { ReturnsService } from "./returns.service";

@Module({
  imports: [AuditLogsModule, CloudinaryModule, OrdersModule, PrismaModule],
  controllers: [AdminReturnsController, BuyerReturnsController, SellerReturnsController, VisitorReturnsController],
  providers: [ReturnsService]
})
export class ReturnsModule {}
