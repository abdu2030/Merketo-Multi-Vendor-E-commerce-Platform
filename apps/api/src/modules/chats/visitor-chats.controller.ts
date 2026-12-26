import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { ChatsService } from "./chats.service";
import { MarkReadDto, ReadChatDto, WriteDto, WriteToStallDto } from "./dto/chat.dto";
import { Party } from "./whose-chat";

const visitor = (linkKey: string): Party => ({ side: "BUYER", linkKey });

/** For someone who bought without an account. The key comes from the link in their email, and only opens what is about that order. */
@Controller("visitor-orders/:linkKey/chats")
export class VisitorChatsController {
  constructor(private readonly chats: ChatsService) {}

  @Post()
  ask(@Param("linkKey") linkKey: string, @Body() { storeId, text }: WriteToStallDto) {
    return this.chats.askAboutOrder({ linkKey }, storeId, text);
  }

  @Get(":chatId")
  getOne(@Param("linkKey") linkKey: string, @Param("chatId", ParseCuidPipe) id: string, @Query() { before }: ReadChatDto) {
    return this.chats.getOne(visitor(linkKey), id, before);
  }

  @Post(":chatId/messages")
  write(@Param("linkKey") linkKey: string, @Param("chatId", ParseCuidPipe) id: string, @Body() { text }: WriteDto) {
    return this.chats.write(visitor(linkKey), id, text);
  }

  @Post(":chatId/read")
  @HttpCode(204)
  markRead(@Param("linkKey") linkKey: string, @Param("chatId", ParseCuidPipe) id: string, @Body() { messageId }: MarkReadDto) {
    return this.chats.markRead(visitor(linkKey), id, messageId);
  }
}
