import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { RefundDecider, Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { PhotoDto } from "../../common/validation/photo.dto";
import { ReadChatDto } from "../chats/dto/chat.dto";
import { OrdersService } from "../orders/orders.service";
import { DisputeMessagesService } from "./dispute-messages.service";
import { AnswerReturnDto, ArrivedDto, AskForHelpDto, AskForReturnDto, SendBackDto } from "./dto/return.dto";
import { ReturnsService } from "./returns.service";

@Controller("orders/:orderId/returns")
@UseGuards(JwtAuthGuard)
export class BuyerReturnsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly orders: OrdersService
  ) {}

  @Post("photos")
  addPhoto(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Body() { file }: PhotoDto) {
    return this.returns.addPhoto({ id, buyerId }, file);
  }

  @Post()
  async ask(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Body() dto: AskForReturnDto) {
    await this.returns.ask({ id, buyerId }, dto);

    return this.orders.getBuyerOrder(buyerId, id);
  }

  @Post(":returnId/sent")
  @HttpCode(200)
  async sendBack(
    @CurrentUser() { id: buyerId }: AuthenticatedUser,
    @Param("orderId", ParseCuidPipe) id: string,
    @Param("returnId", ParseCuidPipe) returnId: string,
    @Body() dto: SendBackDto
  ) {
    await this.returns.sendBack({ id, buyerId }, returnId, dto);

    return this.orders.getBuyerOrder(buyerId, id);
  }

  @Post(":returnId/withdraw")
  @HttpCode(200)
  async withdraw(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Param("returnId", ParseCuidPipe) returnId: string) {
    await this.returns.withdraw({ id, buyerId }, returnId);

    return this.orders.getBuyerOrder(buyerId, id);
  }

  @Post(":returnId/arrived")
  @HttpCode(200)
  async arrived(
    @CurrentUser() { id: buyerId }: AuthenticatedUser,
    @Param("orderId", ParseCuidPipe) id: string,
    @Param("returnId", ParseCuidPipe) returnId: string,
    @Body() { items }: ArrivedDto
  ) {
    await this.returns.arrived({ id, buyerId }, returnId, items);

    return this.orders.getBuyerOrder(buyerId, id);
  }

  @Post(":returnId/help")
  @HttpCode(200)
  async askForHelp(
    @CurrentUser() { id: buyerId }: AuthenticatedUser,
    @Param("orderId", ParseCuidPipe) id: string,
    @Param("returnId", ParseCuidPipe) returnId: string,
    @Body() { note }: AskForHelpDto
  ) {
    await this.returns.askForHelp({ id, buyerId }, returnId, note);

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
  addPhoto(@Param("linkKey") linkKey: string, @Body() { file }: PhotoDto) {
    return this.returns.addPhoto({ linkKey }, file);
  }

  @Post()
  async ask(@Param("linkKey") linkKey: string, @Body() dto: AskForReturnDto) {
    await this.returns.ask({ linkKey }, dto);

    return this.orders.getVisitorOrder(linkKey);
  }

  @Post(":returnId/sent")
  @HttpCode(200)
  async sendBack(@Param("linkKey") linkKey: string, @Param("returnId", ParseCuidPipe) returnId: string, @Body() dto: SendBackDto) {
    await this.returns.sendBack({ linkKey }, returnId, dto);

    return this.orders.getVisitorOrder(linkKey);
  }

  @Post(":returnId/withdraw")
  @HttpCode(200)
  async withdraw(@Param("linkKey") linkKey: string, @Param("returnId", ParseCuidPipe) returnId: string) {
    await this.returns.withdraw({ linkKey }, returnId);

    return this.orders.getVisitorOrder(linkKey);
  }

  @Post(":returnId/arrived")
  @HttpCode(200)
  async arrived(@Param("linkKey") linkKey: string, @Param("returnId", ParseCuidPipe) returnId: string, @Body() { items }: ArrivedDto) {
    await this.returns.arrived({ linkKey }, returnId, items);

    return this.orders.getVisitorOrder(linkKey);
  }

  @Post(":returnId/help")
  @HttpCode(200)
  async askForHelp(@Param("linkKey") linkKey: string, @Param("returnId", ParseCuidPipe) returnId: string, @Body() { note }: AskForHelpDto) {
    await this.returns.askForHelp({ linkKey }, returnId, note);

    return this.orders.getVisitorOrder(linkKey);
  }
}

@Controller("seller/returns")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.returns.listForSeller(user.id);
  }

  @Post(":returnId/answer")
  @HttpCode(204)
  answer(@CurrentUser() user: AuthenticatedUser, @Param("returnId", ParseCuidPipe) returnId: string, @Body() dto: AnswerReturnDto) {
    return this.returns.answerAsSeller(user.id, returnId, dto);
  }
}

@Controller("admin/returns")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminReturnsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly messages: DisputeMessagesService
  ) {}

  @Get(":returnId/messages")
  @Roles(Role.ADMIN, Role.SUPPORT)
  readMessages(@CurrentUser() user: AuthenticatedUser, @Param("returnId", ParseCuidPipe) returnId: string, @Query() { before }: ReadChatDto) {
    return this.messages.read(user.id, returnId, before);
  }

  @Post(":returnId/answer")
  @HttpCode(204)
  answer(@CurrentUser() user: AuthenticatedUser, @Param("returnId", ParseCuidPipe) returnId: string, @Body() dto: AnswerReturnDto) {
    return this.returns.answer(RefundDecider.ADMIN, { actorUserId: user.id }, returnId, dto);
  }
}
