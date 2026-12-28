import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { CancelOrderDto } from "../refunds/dto/refund.dto";
import { RefundsService } from "../refunds/refunds.service";
import { OrdersService } from "./orders.service";

@Controller("orders")
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly refunds: RefundsService
  ) {}

  @Get()
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.ordersService.listBuyerOrders(user.id);
  }

  @Get(":id")
  getMine(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string) {
    return this.ordersService.getBuyerOrder(user.id, id);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  async cancel(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseCuidPipe) id: string, @Body() dto: CancelOrderDto) {
    await this.refunds.cancel({ id, buyerId: user.id }, dto);

    return this.ordersService.getBuyerOrder(user.id, id);
  }
}
