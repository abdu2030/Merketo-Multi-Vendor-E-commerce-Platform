import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { PageQueryDto } from "../stalls/dto/page-query.dto";
import { ChatsService } from "./chats.service";
import { MarkReadDto, ReadChatDto, ReportChatDto, WriteDto, WriteToStallDto } from "./dto/chat.dto";
import { ReportedChatsService } from "./reported-chats.service";
import { Party } from "./whose-chat";

const buyer = ({ id }: AuthenticatedUser): Party => ({ side: "BUYER", userId: id });

/** What a buyer writes to stalls, and what they answer. */
@Controller("chats")
@UseGuards(JwtAuthGuard)
export class BuyerChatsController {
  constructor(
    private readonly chats: ChatsService,
    private readonly reports: ReportedChatsService
  ) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query() { page }: PageQueryDto) {
    return this.chats.list(buyer(user), page);
  }

  @Get("unread-count")
  async countUnread(@CurrentUser() user: AuthenticatedUser) {
    return { unread: await this.chats.countUnread(buyer(user)) };
  }

  @Post("products/:productId")
  askAboutProduct(@CurrentUser() { id }: AuthenticatedUser, @Param("productId", ParseCuidPipe) productId: string, @Body() { text }: WriteDto) {
    return this.chats.askAboutProduct(id, productId, text);
  }

  @Post("orders/:orderId")
  askAboutOrder(@CurrentUser() { id: buyerId }: AuthenticatedUser, @Param("orderId", ParseCuidPipe) id: string, @Body() { storeId, text }: WriteToStallDto) {
    return this.chats.askAboutOrder({ id, buyerId }, storeId, text);
  }

  @Get(":chatId")
  getOne(@CurrentUser() user: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Query() { before }: ReadChatDto) {
    return this.chats.getOne(buyer(user), id, before);
  }

  @Post(":chatId/messages")
  write(@CurrentUser() user: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Body() { text }: WriteDto) {
    return this.chats.write(buyer(user), id, text);
  }

  @Post(":chatId/read")
  @HttpCode(204)
  markRead(@CurrentUser() user: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Body() { messageId }: MarkReadDto) {
    return this.chats.markRead(buyer(user), id, messageId);
  }

  @Post(":chatId/reports")
  @HttpCode(204)
  report(@CurrentUser() user: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Body() dto: ReportChatDto) {
    return this.reports.report(buyer(user), id, dto);
  }
}
