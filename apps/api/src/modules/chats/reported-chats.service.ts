import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { ChatSide, Prisma } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { PrismaService } from "../prisma/prisma.service";
import { openStallWhere } from "../products/products.service";
import { chatEmailSelect, emailAboutClosing } from "./chat-emails";
import { NOT_THERE } from "./chats.service";
import { chatSelect, describeTopic, readMessages } from "./describe-chat";
import { ChatDecision, DecideChatDto, ListReportedChatsDto, ReportChatDto } from "./dto/chat.dto";
import { chatsOf, lockChat, Party, reportedChat } from "./whose-chat";

const CHATS_ON_A_PAGE = 20;
const closed = { closedAt: { not: null } } satisfies Prisma.ChatWhereInput;

/** Conversations where one side found something wrong. Administrators and support staff can read these, and no others. */
@Injectable()
export class ReportedChatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly emailQueue: EmailQueueService
  ) {}

  /** Each side counts once until an administrator decides, and gets the same answer when it asks again. */
  async report(party: Party, id: string, { note, reason }: ReportChatDto) {
    if (!(await this.prisma.chat.count({ where: { AND: [{ id }, chatsOf(party)] } }))) {
      throw new NotFoundException(NOT_THERE);
    }

    await this.prisma.$transaction(async (tx) => {
      await lockChat(tx, id);

      if (await tx.chat.count({ where: { id, ...closed } })) {
        throw new ConflictException("We’ve already closed this conversation.");
      }

      await tx.chatReport.createMany({ data: { chatId: id, side: party.side, reason, note }, skipDuplicates: true });
      await tx.chat.updateMany({ where: { id, reportedAt: null }, data: { reportedAt: new Date() } });
    });
  }

  /** The ones that wait, the oldest first. Or the ones that were closed, the newest first. */
  async list({ page = 1, show }: ListReportedChatsDto) {
    const chats = await this.prisma.chat.findMany({
      where: show ? closed : reportedChat,
      orderBy: [show ? { closedAt: "desc" } : { reportedAt: "asc" }, { id: "asc" }],
      skip: (page - 1) * CHATS_ON_A_PAGE,
      take: CHATS_ON_A_PAGE + 1,
      select: withReports
    });

    return { items: chats.slice(0, CHATS_ON_A_PAGE).map(describeReported), hasMore: chats.length > CHATS_ON_A_PAGE };
  }

  /** The log says who read what people wrote to each other. */
  async read(readerId: string, id: string, before?: string) {
    const chat = await this.prisma.chat.findFirst({ where: { id, OR: [reportedChat, closed] }, select: withReports });

    if (!chat) {
      throw new NotFoundException("Nobody has reported this conversation, or it was decided already.");
    }

    await this.auditLogs.create({ actorUserId: readerId, action: "ADMIN_CHAT_READ", entity: "Chat", entityId: id });

    return { ...describeReported(chat), ...(await readMessages(this.prisma, id, before)) };
  }

  async decide(adminId: string, id: string, { decision, reason = "" }: DecideChatDto) {
    const { from, to } = changes[decision];

    await this.prisma.$transaction(async (tx) => {
      await lockChat(tx, id);
      const reports = await tx.chatReport.findMany({ where: { chatId: id }, orderBy: { createdAt: "asc" }, select: { reason: true, side: true } });
      const { count } = await tx.chat.updateMany({ where: { id, ...from }, data: { ...to, reportedAt: null, ...(decision === "CLOSE" ? { closedAt: new Date(), closedFor: reason } : {}) } });

      if (!count) {
        throw new ConflictException("Someone has already decided about this conversation.");
      }

      // They are answered. The log below keeps the reasons, and both sides can report what comes after this.
      await tx.chatReport.deleteMany({ where: { chatId: id } });
      await this.auditLogs.create({ actorUserId: adminId, action: `ADMIN_CHAT_${decision}`, entity: "Chat", entityId: id, metadata: { reports, ...(reason ? { reason } : {}) } }, tx);
    });

    if (decision === "CLOSE") {
      const chat = await this.prisma.chat.findUniqueOrThrow({ where: { id }, select: chatEmailSelect });
      // A seller whose stall we closed too can't read it any more.
      const isStallOpen = await this.prisma.chat.count({ where: { id, store: openStallWhere } });
      const readers = isStallOpen ? [ChatSide.BUYER, ChatSide.STALL] : [ChatSide.BUYER];
      const now = Date.now();
      await Promise.all(readers.map((reader) => this.emailQueue.enqueue(`chat-closed-${id}-${now}-${reader}`, emailAboutClosing(chat, reader, reason))));
    }
  }
}

/** What an administrator does to a conversation, by how it is now. */
const changes: Record<ChatDecision, { from: Prisma.ChatWhereInput; to: Prisma.ChatUpdateManyMutationInput }> = {
  KEEP: { from: reportedChat, to: {} },
  CLOSE: { from: reportedChat, to: {} },
  OPEN: { from: closed, to: { closedAt: null, closedFor: null } }
};

const withReports = {
  ...chatSelect,
  reports: { orderBy: { createdAt: "asc" }, select: { side: true, reason: true, note: true, createdAt: true } }
} satisfies Prisma.ChatSelect;

function describeReported({ reports, ...chat }: Prisma.ChatGetPayload<{ select: typeof withReports }>) {
  return { ...describeTopic(chat), reports };
}
