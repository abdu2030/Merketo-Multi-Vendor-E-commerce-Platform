import { ChatSide, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { openStallWhere } from "../products/products.service";

/** Who reads or writes: a buyer with an account, whoever has the link of an order, or the seller of a stall. */
export type Party = { side: "BUYER"; userId: string } | { side: "BUYER"; linkKey: string } | { side: "STALL"; userId: string };

/** The conversations that someone may see. Everything about them has to go through this. */
export function chatsOf(party: Party): Prisma.ChatWhereInput {
  if ("linkKey" in party) {
    return { order: { linkKey: party.linkKey } };
  }

  return party.side === ChatSide.BUYER ? { buyerId: party.userId } : { store: stallOfSeller(party.userId) };
}

/** A seller's stall, while it is open to shoppers. */
export function stallOfSeller(userId: string) {
  return { ...openStallWhere, sellerProfile: { ...openStallWhere.sellerProfile, userId } } satisfies Prisma.StoreWhereInput;
}

/** Waits for an administrator. */
export const reportedChat = { closedAt: null, reportedAt: { not: null } } satisfies Prisma.ChatWhereInput;

/** Conversations where the other side wrote something that this side hasn't read yet. */
export function unreadBy(side: ChatSide, { buyerReadAt, stallReadAt }: Prisma.ChatFieldRefs): Prisma.ChatWhereInput {
  return side === ChatSide.BUYER
    ? { stallWroteAt: { not: null }, OR: [{ buyerReadAt: null }, { stallWroteAt: { gt: buyerReadAt } }] }
    : { buyerWroteAt: { not: null }, OR: [{ stallReadAt: null }, { buyerWroteAt: { gt: stallReadAt } }] };
}

export function countUnread(prisma: PrismaService, party: Party) {
  return prisma.chat.count({ where: { AND: [chatsOf(party), unreadBy(party.side, prisma.chat.fields)] } });
}

/** Everyone who changes a conversation waits for the others who do the same. */
export const lockChat = (tx: Prisma.TransactionClient, id: string) => tx.$queryRaw`SELECT "id" FROM "chats" WHERE "id" = ${id} FOR UPDATE`;
