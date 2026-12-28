import { Injectable, NotFoundException } from "@nestjs/common";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { readMessages } from "../chats/describe-chat";
import { PrismaService } from "../prisma/prisma.service";
import { needsMarketplace } from "./what-can-come-back";

/** What a buyer and a stall wrote to each other about an order, for the administrator who has to decide between them, and for support staff. */
@Injectable()
export class DisputeMessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService
  ) {}

  /** Only while a return waits for the marketplace. The log says who read what. */
  async read(readerId: string, returnId: string, before?: string) {
    const parties = await this.prisma.orderReturn.findFirst({ where: { id: returnId, ...needsMarketplace() }, select: { orderId: true, storeId: true } });

    if (!parties) {
      throw new NotFoundException("Nobody waits for us to decide about this, so we can’t read what they wrote.");
    }

    const chat = await this.prisma.chat.findUnique({ where: { orderId_storeId: parties }, select: { id: true } });

    if (!chat) {
      return { messages: [], hasEarlier: false };
    }

    await this.auditLogs.create({ actorUserId: readerId, action: "ADMIN_CHAT_READ", entity: "Chat", entityId: chat.id, metadata: { returnId } });

    return readMessages(this.prisma, chat.id, before);
  }
}
