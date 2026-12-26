import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { PageQueryDto } from "../stalls/dto/page-query.dto";
import { ChatsService } from "./chats.service";
import { MarkReadDto, ReadChatDto, ReportChatDto, WriteDto } from "./dto/chat.dto";
import { ReportedChatsService } from "./reported-chats.service";
import { Party } from "./whose-chat";

const stall = ({ id }: AuthenticatedUser): Party => ({ side: "STALL", userId: id });

/** What buyers write to a stall, and what the seller answers. */
@Controller("seller/chats")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SELLER)
export class SellerChatsController {
  constructor(
    private readonly chats: ChatsService,
    private readonly reports: ReportedChatsService
  ) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query() { page }: PageQueryDto) {
    return this.chats.list(stall(user), page);
  }

  @Post("orders/:orderId")
  writeToBuyer(@CurrentUser() { id }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) orderId: string, @Body() { text }: WriteDto) {
    return this.chats.writeToBuyer(id, orderId, text);
  }

  @Get(":chatId")
  getOne(@CurrentUser() user: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Query() { before }: ReadChatDto) {
    return this.chats.getOne(stall(user), id, before);
  }

  @Post(":chatId/messages")
  write(@CurrentUser() user: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Body() { text }: WriteDto) {
    return this.chats.write(stall(user), id, text);
  }

  @Post(":chatId/read")
  @HttpCode(204)
  markRead(@CurrentUser() user: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Body() { messageId }: MarkReadDto) {
    return this.chats.markRead(stall(user), id, messageId);
  }

  @Post(":chatId/reports")
  @HttpCode(204)
  report(@CurrentUser() user: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Body() dto: ReportChatDto) {
    return this.reports.report(stall(user), id, dto);
  }
}
