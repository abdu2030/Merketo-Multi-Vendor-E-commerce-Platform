import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { EmailActionRateLimitService } from "../auth/email-action-rate-limit.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { PrismaService } from "../prisma/prisma.service";

const MOST_ORDERS = 10;

/** Someone without an account sees an order only through the link in its emails. This sends them those links again. */
@Injectable()
export class VisitorOrderLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailQueue: EmailQueueService,
    private readonly rateLimit: EmailActionRateLimitService
  ) {}

  /** The answer is the same with and without orders, so it doesn't tell a stranger who has bought something. */
  async send(email: string) {
    this.rateLimit.assertCanSend("order-links", email);

    const orders = await this.prisma.order.findMany({
      where: { contactEmail: email, linkKey: { not: null } },
      orderBy: { placedAt: "desc" },
      take: MOST_ORDERS,
      select: { linkKey: true, orderNumber: true, placedAt: true }
    });

    if (orders.length) {
      await this.emailQueue.enqueue(`order-links-${randomUUID()}`, {
        kind: "order-links",
        to: email,
        // Nobody has checked the name that was typed with the order, and anyone can have this email sent.
        recipientName: "",
        orders: orders.map(({ linkKey, orderNumber, placedAt }) => ({ linkKey: linkKey as string, orderNumber, placedAt: placedAt.toISOString() }))
      });
    }

    return { accepted: true };
  }
}
