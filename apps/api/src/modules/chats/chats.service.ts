import { ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from "@nestjs/common";
import { ChatSide, Prisma } from "@prisma/client";
import { buyerOf, contactSelect, Theirs } from "../orders/order-buyer";
import { PrismaService } from "../prisma/prisma.service";
import { buildPublicVisibilityWhere, openStallWhere } from "../products/products.service";
import { stallOf } from "../reviews/what-to-review";
import { chatSelect, describeChat, describeMessage, readMessages } from "./describe-chat";
import { chatsOf, countUnread, lockChat, Party, stallOfSeller } from "./whose-chat";

const CHATS_ON_A_PAGE = 20;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Nobody who means well gets this far. It keeps one person from filling a stall's day. */
const MOST_MESSAGES_AN_HOUR = 30;
const MOST_NEW_QUESTIONS_A_DAY = 10;
export const NOT_THERE = "This conversation wasn’t found.";

/** What buyers and stalls write to each other. */
@Injectable()
export class ChatsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The ones where something was written last are on top. */
  async list(party: Party, page = 1) {
    const chats = await this.prisma.chat.findMany({
      where: chatsOf(party),
      orderBy: [{ lastMessageAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * CHATS_ON_A_PAGE,
      // One more than fits, to know whether there is another page.
      take: CHATS_ON_A_PAGE + 1,
      select: chatSelect
    });

    return { items: chats.slice(0, CHATS_ON_A_PAGE).map((chat) => describeChat(chat, party.side)), hasMore: chats.length > CHATS_ON_A_PAGE };
  }

  countUnread(party: Party) {
    return countUnread(this.prisma, party);
  }

  async getOne(party: Party, id: string, before?: string) {
    const chat = await this.prisma.chat.findFirst({ where: { AND: [{ id }, chatsOf(party)] }, select: chatSelect });

    if (!chat) {
      throw new NotFoundException(NOT_THERE);
    }

    return { ...describeChat(chat, party.side), ...(await readMessages(this.prisma, id, before)) };
  }

  /** The same person asks about the same product in the same conversation. */
  async askAboutProduct(userId: string, productId: string, text: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, ...buildPublicVisibilityWhere() },
      select: { title: true, storeId: true, store: { select: { sellerProfile: { select: { userId: true } } } } }
    });

    if (!product) {
      throw new NotFoundException("This isn’t in the shop any more.");
    }

    if (product.store.sellerProfile.userId === userId) {
      throw new ForbiddenException("This is your own stall.");
    }

    return this.prisma.$transaction(async (tx) => {
      // One at a time, or many questions at the same moment would all count as the first.
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
      const which = { productId_buyerId: { productId, buyerId: userId } };
      const known = await tx.chat.findUnique({ where: which, select: { id: true } });

      if (!known && (await tx.chat.count({ where: { buyerId: userId, orderId: null, createdAt: { gt: new Date(Date.now() - DAY_MS) } } })) >= MOST_NEW_QUESTIONS_A_DAY) {
        throw tooMany("You’ve asked about a lot of things today. Try again tomorrow.");
      }

      const { id } = known ?? (await tx.chat.create({ data: { productId, buyerId: userId, storeId: product.storeId, productTitle: product.title }, select: { id: true } }));

      return this.add(tx, id, ChatSide.BUYER, text);
    });
  }

  async askAboutOrder(theirs: Theirs, storeId: string, text: string) {
    const order = await this.prisma.order.findFirst({
      where: { ...theirs, items: { some: { storeId } } },
      select: orderSelect
    });

    if (!order) {
      throw new NotFoundException("Order was not found.");
    }

    return this.writeAboutOrder(order, storeId, ChatSide.BUYER, text);
  }

  /** A seller only starts about an order. Nobody gets messages from stalls they never bought from. */
  async writeToBuyer(userId: string, orderId: string, text: string) {
    const store = await this.prisma.store.findFirst({ where: stallOfSeller(userId), select: { id: true } });
    const order = store && (await this.prisma.order.findFirst({ where: { id: orderId, items: { some: { storeId: store.id } } }, select: orderSelect }));

    if (!order) {
      throw new NotFoundException("Order was not found.");
    }

    return this.writeAboutOrder(order, store.id, ChatSide.STALL, text);
  }

  /** One conversation for each stall in an order, whoever starts it. */
  private async writeAboutOrder(order: OrderRecord, storeId: string, side: ChatSide, text: string) {
    const { buyerId, id: orderId } = order;

    // Also when they bought it without their account.
    if (await this.prisma.store.count({ where: { id: storeId, ...stallOf(buyerOf(order).email) } })) {
      throw new ForbiddenException("You bought this from your own stall.");
    }

    return this.prisma.$transaction(async (tx) => {
      // Both sides can start at the same moment, and then the second one joins the first.
      await tx.chat.createMany({ data: { orderId, storeId, buyerId }, skipDuplicates: true });
      const { id } = await tx.chat.findUniqueOrThrow({ where: { orderId_storeId: { orderId, storeId } }, select: { id: true } });

      return this.add(tx, id, side, text);
    });
  }

  write(party: Party, id: string, text: string) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.chat.count({ where: { AND: [{ id }, chatsOf(party)] } }))) {
        throw new NotFoundException(NOT_THERE);
      }

      return this.add(tx, id, party.side, text);
    });
  }

  /** Call this only for someone who may write here. */
  private async add(tx: Prisma.TransactionClient, chatId: string, side: ChatSide, text: string) {
    // Messages come one after another, so that the last one is really the last.
    await lockChat(tx, chatId);
    const { buyer, closedAt, lastMessageAt } = await tx.chat.findUniqueOrThrow({ where: { id: chatId }, select: { buyer: { select: { closedAt: true } }, closedAt: true, lastMessageAt: true } });

    if (closedAt) {
      throw new ConflictException("We closed this conversation, so nobody can write in it any more.");
    }

    if (buyer?.closedAt) {
      throw new ConflictException("This buyer closed their account, so nobody would read your message.");
    }

    if (side === ChatSide.BUYER && !(await tx.chat.count({ where: { id: chatId, store: openStallWhere } }))) {
      throw new ConflictException("This stall isn’t open any more, so nobody would read your message.");
    }

    if ((await tx.chatMessage.count({ where: { chatId, side, createdAt: { gt: new Date(Date.now() - HOUR_MS) } } })) >= MOST_MESSAGES_AN_HOUR) {
      throw tooMany("You’ve written a lot in the last hour. Try again later.");
    }

    // The clocks of two servers can differ a little.
    const createdAt = new Date(Math.max(Date.now(), lastMessageAt.getTime() + 1));
    const message = await tx.chatMessage.create({ data: { chatId, side, text, createdAt } });
    await tx.chat.update({ where: { id: chatId }, data: { lastMessageAt: createdAt, ...(side === ChatSide.BUYER ? { buyerWroteAt: createdAt } : { stallWroteAt: createdAt }) } });

    return { chatId, message: describeMessage(message) };
  }

  /** Up to a message, and never back again. */
  async markRead(party: Party, id: string, messageId: string) {
    const message = await this.prisma.chatMessage.findFirst({ where: { id: messageId, chatId: id, chat: chatsOf(party) }, select: { createdAt: true } });

    if (!message) {
      throw new NotFoundException(NOT_THERE);
    }

    const field = party.side === ChatSide.BUYER ? "buyerReadAt" : "stallReadAt";
    await this.prisma.chat.updateMany({ where: { id, OR: [{ [field]: null }, { [field]: { lt: message.createdAt } }] }, data: { [field]: message.createdAt } });
  }
}

const orderSelect = { id: true, buyerId: true, ...contactSelect, buyer: { select: { email: true, fullName: true } } } satisfies Prisma.OrderSelect;

type OrderRecord = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

const tooMany = (message: string) => new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
