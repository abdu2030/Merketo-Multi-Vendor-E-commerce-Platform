import { Module } from "@nestjs/common";
import { RefundsModule } from "../refunds/refunds.module";
import { OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";
import { VisitorOrderLinksService } from "./visitor-order-links.service";
import { VisitorOrdersController } from "./visitor-orders.controller";

@Module({
  imports: [RefundsModule],
  controllers: [OrdersController, VisitorOrdersController],
  providers: [OrdersService, VisitorOrderLinksService],
  exports: [OrdersService]
})
export class OrdersModule {}
