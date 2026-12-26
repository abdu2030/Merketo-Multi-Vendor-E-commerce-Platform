import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { ChatSide, Prisma } from "@prisma/client";
import { EmailQueueService } from "../jobs/email-queue.service";
import { PrismaService } from "../prisma/prisma.service";
import { openStallWhere } from "../products/products.service";
import { chatEmailSelect, emailAboutMessages } from "./chat-emails";
import { unreadBy } from "./whose-chat";

const LOOK_EVERY_MS = 60_000;
/** Someone who has the page open reads it before this, and a few short messages in a row become one email. */
const WAIT_MS = 2 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** A server that was away for longer doesn't come back with old news. */
const OLDEST_MS = 2 * DAY_MS;
const MOST_IN_AN_EMAIL = 5;
const MOST_AT_ONCE = 100;

/** Tells each side about messages that wait for them. */
@Injectable()
export class ChatMailer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ChatMailer.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailQueue: EmailQueueService
  ) {}

  onApplicationBootstrap() {
    // At startup too, because a host that sleeps when nobody visits can sleep before an email went out.
    void this.run();
    this.timer = setInterval(() => void this.run(), LOOK_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Safe to call at any time, and on several servers at once. */
  async sendDue(now = new Date()) {
    for (const reader of [ChatSide.BUYER, ChatSide.STALL]) {
      const chats = await this.prisma.chat.findMany({ where: this.waitingFor(reader, now), orderBy: { lastMessageAt: "asc" }, take: MOST_AT_ONCE, select: waitingSelect });

      for (const chat of chats) {
        try {
          await this.tell(chat, reader);
        } catch {
          this.logger.error(`An email about conversation ${chat.id} could not be sent.`);
        }
      }
    }
  }

  private waitingFor(reader: ChatSide, now: Date): Prisma.ChatWhereInput {
    const { fields } = this.prisma.chat;
    const before = (ms: number) => new Date(now.getTime() - ms);
    const isStall = reader === ChatSide.STALL;
    const [wrote, emailed] = isStall ? (["buyerWroteAt", "stallEmailedAt"] as const) : (["stallWroteAt", "buyerEmailedAt"] as const);

    return {
      closedAt: null,
      lastMessageAt: { gt: before(OLDEST_MS) },
      [wrote]: { lte: before(WAIT_MS) },
      AND: [
        unreadBy(reader, fields),
        // They have read what the last email was about, or a day has passed since then.
        { OR: [{ [emailed]: null }, { [emailed]: { lte: isStall ? fields.stallReadAt : fields.buyerReadAt } }, { [emailed]: { lt: fields[wrote], lte: before(DAY_MS) } }] },
        // Anyone can sign up with somebody else's address. An order already sent emails there.
        isStall ? { store: openStallWhere } : { OR: [{ orderId: { not: null } }, { buyer: { emailVerifiedAt: { not: null } } }] }
      ]
    };
  }

  private async tell(chat: Prisma.ChatGetPayload<{ select: typeof waitingSelect }>, reader: ChatSide) {
    const [writer, wroteAt, readAt, emailed] =
      reader === ChatSide.STALL
        ? ([ChatSide.BUYER, chat.buyerWroteAt!, chat.stallReadAt, "stallEmailedAt"] as const)
        : ([ChatSide.STALL, chat.stallWroteAt!, chat.buyerReadAt, "buyerEmailedAt"] as const);
    const { count } = await this.prisma.chat.updateMany({ where: { id: chat.id, [emailed]: chat[emailed] }, data: { [emailed]: wroteAt } });

    if (!count) {
      // Another server was faster.
      return;
    }

    const newest = await this.prisma.chatMessage.findMany({
      where: { chatId: chat.id, side: writer, createdAt: { lte: wroteAt, ...(readAt ? { gt: readAt } : {}) } },
      orderBy: { createdAt: "desc" },
      take: MOST_IN_AN_EMAIL,
      select: { text: true }
    });
    const texts = newest.reverse().map(({ text }) => text);

    await this.emailQueue.enqueue(`chat-message-${chat.id}-${reader}-${wroteAt.getTime()}`, emailAboutMessages(chat, reader, texts));
  }

  private async run() {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;

    try {
      await this.sendDue();
    } catch {
      this.logger.error("Emails about messages could not be sent. Trying again on the next run.");
    } finally {
      this.isRunning = false;
    }
  }
}

const waitingSelect = {
  ...chatEmailSelect,
  buyerWroteAt: true,
  stallWroteAt: true,
  buyerReadAt: true,
  stallReadAt: true,
  buyerEmailedAt: true,
  stallEmailedAt: true
} satisfies Prisma.ChatSelect;
