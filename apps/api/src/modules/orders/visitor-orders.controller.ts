import { Body, Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { SendOrderLinksDto } from "./dto/send-order-links.dto";
import { OrdersService } from "./orders.service";
import { VisitorOrderLinksService } from "./visitor-order-links.service";

@Controller("visitor-orders")
export class VisitorOrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly visitorOrderLinks: VisitorOrderLinksService
  ) {}

  @Post("links")
  @HttpCode(202)
  sendLinks(@Body() { email }: SendOrderLinksDto) {
    return this.visitorOrderLinks.send(email);
  }

  @Get(":linkKey")
  getOne(@Param("linkKey") linkKey: string) {
    return this.ordersService.getVisitorOrder(linkKey);
  }
}
