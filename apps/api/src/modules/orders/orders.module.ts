import { Module } from "@nestjs/common";
import { OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";
import { VisitorOrdersController } from "./visitor-orders.controller";

@Module({
  controllers: [OrdersController, VisitorOrdersController],
  providers: [OrdersService]
})
export class OrdersModule {}
