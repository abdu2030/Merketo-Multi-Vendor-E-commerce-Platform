import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { BuyerChatsController } from "./buyer-chats.controller";
import { ChatsService } from "./chats.service";

@Module({
  imports: [PrismaModule],
  controllers: [BuyerChatsController],
  providers: [ChatsService]
})
export class ChatsModule {}
