import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { DecideChatDto, ListReportedChatsDto, ReadChatDto } from "./dto/chat.dto";
import { ReportedChatsService } from "./reported-chats.service";

@Controller("admin/chats")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ReportedChatsController {
  constructor(private readonly chats: ReportedChatsService) {}

  @Get()
  @Roles(Role.ADMIN, Role.SUPPORT)
  list(@Query() query: ListReportedChatsDto) {
    return this.chats.list(query);
  }

  @Get(":chatId")
  @Roles(Role.ADMIN, Role.SUPPORT)
  read(@CurrentUser() { id: readerId }: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Query() { before }: ReadChatDto) {
    return this.chats.read(readerId, id, before);
  }

  @Post(":chatId/decision")
  @HttpCode(204)
  decide(@CurrentUser() { id: adminId }: AuthenticatedUser, @Param("chatId", ParseCuidPipe) id: string, @Body() dto: DecideChatDto) {
    return this.chats.decide(adminId, id, dto);
  }
}
