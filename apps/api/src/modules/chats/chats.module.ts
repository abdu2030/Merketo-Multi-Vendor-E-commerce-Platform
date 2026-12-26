import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { BuyerChatsController } from "./buyer-chats.controller";
import { ChatsService } from "./chats.service";
import { SellerChatsController } from "./seller-chats.controller";
import { VisitorChatsController } from "./visitor-chats.controller";

@Module({
  imports: [PrismaModule],
  controllers: [BuyerChatsController, SellerChatsController, VisitorChatsController],
  providers: [ChatsService]
})
export class ChatsModule {}
