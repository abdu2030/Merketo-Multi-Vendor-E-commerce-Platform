import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, Role } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { EmailQueueService } from "../jobs/email-queue.service";
import { PrismaService } from "../prisma/prisma.service";

/** Who can become one of the support staff. A seller would see what other stalls sell, and to whom. */
const canJoin = { role: Role.BUYER, sellerProfile: null, emailVerifiedAt: { not: null } } satisfies Prisma.UserWhereInput;

/** The people who help buyers. An administrator is set up on the server, and can't be added or taken off here. */
@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly emailQueue: EmailQueueService
  ) {}

  async list() {
    const people = await this.prisma.user.findMany({
      where: { role: { in: [Role.ADMIN, Role.SUPPORT] } },
      orderBy: [{ role: "asc" }, { fullName: "asc" }, { id: "asc" }],
      select: { id: true, fullName: true, email: true, role: true }
    });

    return { people };
  }

  async add(adminId: string, address: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: address.trim().toLowerCase() },
      select: { id: true, email: true, fullName: true, role: true, emailVerifiedAt: true }
    });

    if (!user) {
      throw new NotFoundException("Nobody has an account with that email address. Ask them to create one first.");
    }

    if (user.role === Role.ADMIN || user.role === Role.SUPPORT) {
      throw new ConflictException("They are in the team already.");
    }

    // We send their codes there, so it has to be theirs.
    if (!user.emailVerifiedAt) {
      throw new ConflictException("They haven’t confirmed their email address yet. The link is in the first email that we sent them.");
    }

    await this.change(adminId, user.id, canJoin, Role.SUPPORT, "They have a stall, or asked for one. Someone who sells here can’t see every stall’s orders.");
    await this.emailQueue.enqueue(`joined-team-${user.id}-${Date.now()}`, { kind: "joined-team", to: user.email, recipientName: user.fullName });
  }

  async remove(adminId: string, userId: string) {
    await this.change(adminId, userId, { role: Role.SUPPORT }, Role.BUYER, "They aren’t in the team any more.");
  }

  /** They are signed out everywhere, so that what they can do changes at once. */
  private async change(adminId: string, userId: string, from: Prisma.UserWhereInput, role: Role, problem: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({ where: { ...from, id: userId }, data: { role, signInCodeHash: null, signInCodeExpiresAt: null } });

      if (!count) {
        throw new ConflictException(problem);
      }

      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.auditLogs.create({ actorUserId: adminId, action: role === Role.SUPPORT ? "SUPPORT_ROLE_GIVEN" : "SUPPORT_ROLE_TAKEN", entity: "User", entityId: userId }, tx);
    });
  }
}
