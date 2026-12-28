import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { PrismaModule } from "../prisma/prisma.module";
import { BuyerChatsController } from "./buyer-chats.controller";
import { ChatMailer } from "./chat-mailer.service";
import { ChatsService } from "./chats.service";
import { ReportedChatsController } from "./reported-chats.controller";
import { ReportedChatsService } from "./reported-chats.service";
import { SellerChatsController } from "./seller-chats.controller";
import { VisitorChatsController } from "./visitor-chats.controller";

@Module({
  imports: [AuditLogsModule, PrismaModule],
  controllers: [BuyerChatsController, ReportedChatsController, SellerChatsController, VisitorChatsController],
  providers: [ChatMailer, ChatsService, ReportedChatsService]
})
export class ChatsModule {}
