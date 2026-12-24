import { Body, Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { CancelOrderDto } from "../refunds/dto/refund.dto";
import { RefundsService } from "../refunds/refunds.service";
import { SendOrderLinksDto } from "./dto/send-order-links.dto";
import { OrdersService } from "./orders.service";
import { VisitorOrderLinksService } from "./visitor-order-links.service";

@Controller("visitor-orders")
export class VisitorOrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly visitorOrderLinks: VisitorOrderLinksService,
    private readonly refunds: RefundsService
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

  @Post(":linkKey/cancel")
  @HttpCode(200)
  async cancel(@Param("linkKey") linkKey: string, @Body() dto: CancelOrderDto) {
    await this.refunds.cancel({ linkKey }, dto);

    return this.ordersService.getVisitorOrder(linkKey);
  }
}
