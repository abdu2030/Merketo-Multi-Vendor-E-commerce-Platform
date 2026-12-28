import { Injectable } from "@nestjs/common";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { AuthService } from "../auth/auth.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { PrismaService } from "../prisma/prisma.service";
import { StallOpeningService } from "../stalls/stall-opening.service";
import { PayoutAccountDto } from "./dto/payout-account.dto";
import { findOpenStall } from "./open-stall";

type Account = { bank: string; holder: string; number: string; createdAt: Date };

/** The whole number is only for the administrator who sends the money. Everyone else reads how it ends. */
export function describeAccount({ bank, createdAt, holder, number }: Account) {
  return { bank, holder, ending: number.replace(/[^A-Za-z0-9]/g, "").slice(-4), since: createdAt };
}

@Injectable()
export class PayoutAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly auditLogs: AuditLogsService,
    private readonly emailQueue: EmailQueueService,
    private readonly opening: StallOpeningService
  ) {}

  async get(userId: string) {
    const { id } = await findOpenStall(this.prisma, userId);
    const account = await this.prisma.payoutAccount.findFirst({ where: { storeId: id }, orderBy: { createdAt: "desc" } });

    return { account: account && describeAccount(account) };
  }

  async change(userId: string, { password, ...details }: PayoutAccountDto) {
    const { id: storeId } = await findOpenStall(this.prisma, userId);

    await this.auth.confirmPassword(userId, password);

    const { account, user } = await this.opening.change(storeId, async (tx) => {
      const account = await tx.payoutAccount.create({ data: { storeId, ...details } });
      const { bank, ending } = describeAccount(account);

      await this.auditLogs.create({ actorUserId: userId, action: "PAYOUT_ACCOUNT_CHANGED", entity: "Store", entityId: storeId, metadata: { accountId: account.id, bank, ending } }, tx);

      return { account, user: await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, fullName: true } }) };
    });
    const described = describeAccount(account);

    // If it wasn't the seller, this is how they find out before any money goes there.
    await this.emailQueue.enqueue(`payout-account-${account.id}`, { kind: "payout-account", to: user.email, recipientName: user.fullName, bank: described.bank, ending: described.ending });

    return { account: described };
  }
}
