import { ConflictException, Injectable } from "@nestjs/common";
import { PayoutStatus, Prisma, SellerStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { toDay } from "../delivery/delivery";
import { EmailQueueService } from "../jobs/email-queue.service";
import { PrismaService } from "../prisma/prisma.service";
import { ListPayoutsDto, PayoutFailedDto, PayoutSentDto } from "./dto/admin-payout.dto";
import { describeAccount } from "./payout-accounts.service";

const PAYOUTS_ON_A_PAGE = 20;

/** Payouts that a stall doesn't have yet. */
export const unsentPayout = { status: { in: [PayoutStatus.PENDING, PayoutStatus.FAILED] } } satisfies Prisma.PayoutWhereInput;

/** We don't move any money ourselves. An administrator sends it from the marketplace's own bank, and tells us here how it went. */
@Injectable()
export class AdminPayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly emailQueue: EmailQueueService
  ) {}

  /** The ones to send, the oldest first, or the ones that were sent, the newest first. */
  async list({ page = 1, show }: ListPayoutsDto) {
    const where = show ? { status: PayoutStatus.PAID } : unsentPayout;
    const [payouts, { _count: count, _sum: sum }] = await Promise.all([
      this.prisma.payout.findMany({
        where,
        orderBy: show ? [{ paidAt: "desc" }, { id: "asc" }] : [{ dueOn: "asc" }, { id: "asc" }],
        skip: (page - 1) * PAYOUTS_ON_A_PAGE,
        // One more than fits, to know whether there is another page.
        take: PAYOUTS_ON_A_PAGE + 1,
        select: {
          id: true,
          dueOn: true,
          amountCents: true,
          status: true,
          paidAt: true,
          updatedAt: true,
          reference: true,
          failureReason: true,
          account: true,
          store: { select: { name: true, slug: true, status: true, payoutAccounts: { orderBy: { createdAt: "desc" }, take: 2 } } }
        }
      }),
      this.prisma.payout.aggregate({ where, _count: true, _sum: { amountCents: true } })
    ]);

    return {
      count,
      totalCents: sum.amountCents ?? 0,
      items: payouts.slice(0, PAYOUTS_ON_A_PAGE).map(({ account, dueOn, store: { payoutAccounts: [now, before], status, ...store }, ...payout }) => ({
        ...payout,
        day: toDay(dueOn),
        store: { ...store, isOpen: status === SellerStatus.APPROVED },
        /** Where to send it. Only here does anyone get the whole number, and only while they need it. */
        sendTo: show ? null : now && { accountId: now.id, bank: now.bank, holder: now.holder, number: now.number, changedAt: before ? now.createdAt : null },
        sentTo: account && describeAccount(account)
      })),
      hasMore: payouts.length > PAYOUTS_ON_A_PAGE
    };
  }

  async markSent(adminUserId: string, id: string, { accountId, reference, updatedAt }: PayoutSentDto) {
    await this.settle(adminUserId, id, "PAYOUT_SENT", { ...unsentPayout, updatedAt: new Date(updatedAt), store: { payoutAccounts: { some: { id: accountId } } } }, { status: PayoutStatus.PAID, paidAt: new Date(), accountId, reference: reference ?? null, failureReason: null });
  }

  /** It couldn't be sent, or the bank sent it back. It stays in the list until it was sent after all. */
  async markFailed(adminUserId: string, id: string, { reason, updatedAt }: PayoutFailedDto) {
    await this.settle(adminUserId, id, "PAYOUT_FAILED", { updatedAt: new Date(updatedAt), status: { in: [PayoutStatus.PENDING, PayoutStatus.PAID] } }, { status: PayoutStatus.FAILED, paidAt: null, failureReason: reason });
  }

  /** Whoever decides with an old page has to look again, or money that was sent could be sent a second time. */
  private async settle(adminUserId: string, id: string, action: "PAYOUT_SENT" | "PAYOUT_FAILED", from: Prisma.PayoutWhereInput, data: Prisma.PayoutUncheckedUpdateManyInput) {
    const payout = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payout.updateMany({ where: { AND: [{ id }, from] }, data });

      if (!count) {
        throw new ConflictException("This payout has just changed. Load the page again before you do anything with it.");
      }

      const payout = await tx.payout.findUniqueOrThrow({
        where: { id },
        select: { amountCents: true, currency: true, dueOn: true, updatedAt: true, reference: true, failureReason: true, account: true, store: { select: { id: true, sellerProfile: { select: { user: { select: { email: true, fullName: true } } } } } } }
      });
      const { amountCents, failureReason, reference, store } = payout;

      await this.auditLogs.create({ actorUserId: adminUserId, action, entity: "Payout", entityId: id, metadata: { storeId: store.id, amountCents, accountId: payout.account?.id ?? null, reference, failureReason } }, tx);

      return payout;
    });
    const { email, fullName } = payout.store.sellerProfile.user;
    const account = payout.account && describeAccount(payout.account);

    await this.emailQueue.enqueue(`payout-${id}-${payout.updatedAt.getTime()}`, {
      kind: "payout",
      news: action === "PAYOUT_SENT" ? "SENT" : "FAILED",
      to: email,
      recipientName: fullName,
      payoutId: id,
      day: toDay(payout.dueOn),
      amountCents: payout.amountCents,
      currency: payout.currency,
      bank: account?.bank,
      ending: account?.ending,
      reference: payout.reference ?? undefined,
      reason: payout.failureReason ?? undefined
    });
  }
}
