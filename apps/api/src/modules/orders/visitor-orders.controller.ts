import { Controller, Get, Param } from "@nestjs/common";
import { OrdersService } from "./orders.service";

@Controller("visitor-orders")
export class VisitorOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get(":linkKey")
  getOne(@Param("linkKey") linkKey: string) {
    return this.ordersService.getVisitorOrder(linkKey);
  }
}
