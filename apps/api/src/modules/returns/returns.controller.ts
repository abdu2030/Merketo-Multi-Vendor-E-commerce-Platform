import { Body, Controller, Param, Post, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { OrdersService } from "../orders/orders.service";
import { AskForReturnDto, ReturnPhotoDto } from "./dto/return.dto";
import { ReturnsService } from "./returns.service";

@Controller("orders/:orderId/returns")
@UseGuards(JwtAuthGuard)
export class BuyerReturnsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly orders: OrdersService
  ) {}

  @Post("photos")
  addPhoto(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Body() { file }: ReturnPhotoDto) {
    return this.returns.addPhoto({ id, buyerId }, file);
  }

  @Post()
  async ask(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Body() dto: AskForReturnDto) {
    await this.returns.ask({ id, buyerId }, dto);

    return this.orders.getBuyerOrder(buyerId, id);
  }
}

/** For someone who bought without an account. The key comes from the link in their email. */
@Controller("visitor-orders/:linkKey/returns")
export class VisitorReturnsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly orders: OrdersService
  ) {}

  @Post("photos")
  addPhoto(@Param("linkKey") linkKey: string, @Body() { file }: ReturnPhotoDto) {
    return this.returns.addPhoto({ linkKey }, file);
  }

  @Post()
  async ask(@Param("linkKey") linkKey: string, @Body() dto: AskForReturnDto) {
    await this.returns.ask({ linkKey }, dto);

    return this.orders.getVisitorOrder(linkKey);
  }
}
