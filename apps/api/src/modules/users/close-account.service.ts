import { ConflictException, Injectable } from "@nestjs/common";
import { OrderStatus, PaymentStatus, Prisma, RefundStatus, Role } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { AuthService } from "../auth/auth.service";
import { expectArrival } from "../delivery/expect-arrival";
import { EmailQueueService } from "../jobs/email-queue.service";
import { isClosed } from "../orders/order-status";
import { DAYS_AFTER_ARRIVAL, isUndecided } from "../payouts/when";
import { PrismaService } from "../prisma/prisma.service";
import { CLOSED_NAME, closedAddress } from "./closed-account";

const DAY = 86_400_000;

/**
 * Takes out of an account everything that says whose it was.
 * What was sold stays, and so does what a stall was told, because the stall and the marketplace need both.
 */
@Injectable()
export class CloseAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly auditLogs: AuditLogsService,
    private readonly emailQueue: EmailQueueService
  ) {}

  async close(userId: string, password: string) {
    await this.auth.confirmPassword(userId, password);

    const { email, fullName } = await this.prisma.$transaction(async (tx) => {
      // An order, an address or a sign-in that is being saved at this moment comes first. What comes later has to wait.
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, fullName: true, role: true, sellerProfile: { select: { id: true } } } });
      const problem = user.sellerProfile || user.role === Role.SELLER ? HAS_STALL : isInTeam(user.role) ? IN_TEAM : await findUnfinished(tx, userId);

      if (problem) {
        throw new ConflictException(problem);
      }

      await forget(tx, userId, user.email);
      await this.auditLogs.create({ actorUserId: userId, action: "ACCOUNT_CLOSED", entity: "User", entityId: userId }, tx);

      return user;
    });

    // The last thing we send there. It also tells the owner when somebody else did this.
    await this.emailQueue.enqueue(`account-closed-${userId}`, { kind: "account-closed", to: email, recipientName: fullName });
  }
}

const HAS_STALL = "You have a stall. Its orders and your money have to be settled first, so write to us, and we close both for you.";
const IN_TEAM = "You’re in the marketplace’s team. An administrator has to take you off it first.";

const isInTeam = (role: Role) => role === Role.ADMIN || role === Role.SUPPORT;

/** Why someone can't go yet, in words for them. After this we can't reach them any more. */
async function findUnfinished(tx: Prisma.TransactionClient, buyerId: string) {
  const [payments, orders] = [
    await tx.payment.findMany({
      where: { OR: [{ buyerId }, { cart: { userId: buyerId } }], AND: { OR: [{ status: PaymentStatus.PENDING }, { refundReason: { not: null }, refundedAt: null }] } },
      select: { refundReason: true }
    }),
    await tx.order.findMany({
      where: { buyerId },
      select: {
        placedAt: true,
        items: { select: { storeId: true, sellerFulfillmentStatus: true, sentAt: true } },
        deliveries: { select: { storeId: true, sendBy: true, arrivesFrom: true, arrivesTo: true } },
        refunds: { where: { status: { not: RefundStatus.SENT } }, select: { id: true } },
        returns: { select: { answeredBy: true, helpAskedAt: true, status: true } }
      }
    })
  ];

  if (payments.some(({ refundReason }) => refundReason) || orders.some(({ refunds }) => refunds.length)) {
    return "Some of your money is still on its way back to you. Once you have it, you can close your account.";
  }

  if (payments.length) {
    return "You opened the payment page a moment ago, and it can still be paid. Try again in half an hour.";
  }

  if (orders.some(({ returns }) => returns.some(isUndecided))) {
    return "You have a return that isn’t finished. Once it is, or once you’ve taken it back, you can close your account.";
  }

  if (orders.some(isUnderWay)) {
    return "Something you bought hasn’t arrived yet. Once it has, or once you’ve cancelled it, you can close your account.";
  }

  return null;
}

type Bought = Prisma.OrderGetPayload<{
  select: {
    placedAt: true;
    items: { select: { storeId: true; sellerFulfillmentStatus: true; sentAt: true } };
    deliveries: { select: { storeId: true; sendBy: true; arrivesFrom: true; arrivesTo: true } };
  };
}>;

/** A stall doesn't always say that something arrived. Then it counts as there once the buyer has had time to say that it never came. */
function isUnderWay({ deliveries, items, placedAt }: Bought) {
  return items.some(({ sellerFulfillmentStatus: status, sentAt, storeId }) => {
    if (status !== OrderStatus.SHIPPED) {
      return status !== OrderStatus.DELIVERED && !isClosed(status);
    }

    const { to } = expectArrival(sentAt ?? placedAt, deliveries.find((delivery) => delivery.storeId === storeId));

    return Date.now() < to.getTime() + DAYS_AFTER_ARRIVAL * DAY;
  });
}

async function forget(tx: Prisma.TransactionClient, userId: string, email: string) {
  await tx.address.deleteMany({ where: { userId } });
  await tx.cart.deleteMany({ where: { userId } });
  await tx.savedProduct.deleteMany({ where: { userId } });
  await tx.storeFollow.deleteMany({ where: { userId } });
  await tx.stockAlert.deleteMany({ where: { email } });
  await tx.notification.deleteMany({ where: { userId } });
  await tx.sellerApplication.deleteMany({ where: { userId } });
  await tx.refreshToken.deleteMany({ where: { userId } });
  // An order keeps where it was sent to, in case the buyer's bank asks us. The phone number was only for the courier.
  await tx.$executeRaw`UPDATE "orders" SET "contactName" = NULL, "shippingAddress" = "shippingAddress" - 'id' - 'label' - 'phone' WHERE "buyerId" = ${userId}`;
  await tx.$executeRaw`
    UPDATE "payments" SET "checkoutSnapshot" = jsonb_set("checkoutSnapshot", '{shippingAddress}', jsonb_build_object('country', "checkoutSnapshot" #> '{shippingAddress,country}'))
    WHERE "buyerId" = ${userId} AND jsonb_typeof("checkoutSnapshot" -> 'shippingAddress') = 'object'`;
  await tx.user.update({
    where: { id: userId },
    data: {
      closedAt: new Date(),
      email: closedAddress(userId),
      emailVerificationTokenExpiresAt: null,
      emailVerificationTokenHash: null,
      emailVerifiedAt: null,
      fullName: CLOSED_NAME,
      // No password leads to this.
      passwordHash: "",
      phone: null,
      resetTokenExpiresAt: null,
      resetTokenHash: null,
      role: Role.BUYER,
      signInCodeExpiresAt: null,
      signInCodeHash: null
    }
  });
}
