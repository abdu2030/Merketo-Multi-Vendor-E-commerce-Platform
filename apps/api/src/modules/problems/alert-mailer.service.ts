import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { PaymentStatus, RefundStatus, Role } from "@prisma/client";
import { setTimeout as wait } from "node:timers/promises";
import { MailService } from "../mail/mail.service";
import { QueuedEmailJob } from "../mail/mail.types";
import { PrismaService } from "../prisma/prisma.service";
import { stuckRefund } from "../refunds/what-is-left";
import { canBeSettled, stuckWithoutOrder } from "../refunds/without-order";
import { ProblemsService } from "./problems.service";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** One bad minute isn't worth an email. */
const MINUTES_AWAY = 3;
const LONGEST_ANSWER_MS = 20_000;
const WAIT_AFTER_FAILURE_MS = 10 * MINUTE_MS;
const MOST_AT_ONCE = 100;

type Without<Job> = Job extends unknown ? Omit<Job, "to" | "recipientName"> : never;
type Alert = Without<Extract<QueuedEmailJob, { kind: "database-away" | "money-alert" | "problem-alert" }>>;

/**
 * Emails the administrators when something goes wrong, so that they don't have to hear it from a customer.
 * It sends the emails itself, because the queue for the others can be what went wrong.
 */
@Injectable()
export class AlertMailer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AlertMailer.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;
  /** Kept here, for when the database can't tell. */
  private administrators: { email: string; fullName: string }[] = [];
  private awaySince?: Date;
  private saidAwayAt = 0;
  private saidProblemsAt = 0;
  private waitUntil = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly problems: ProblemsService
  ) {}

  onApplicationBootstrap() {
    void this.run();
    this.timer = setInterval(() => void this.run(), MINUTE_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Safe to call at any time, and on several servers at once. */
  async run(now = new Date()) {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;

    try {
      const isThere = await this.reachDatabase();

      if (!this.mail.isConfigured() || !this.administrators.length || now.getTime() < this.waitUntil) {
        return;
      }

      if (isThere) {
        await this.tryTo(() => this.tellAboutMoney(now));
        await this.tryTo(() => this.tellAboutProblems(now));
      } else {
        await this.tellItIsAway(now);
      }
    } finally {
      this.isRunning = false;
    }
  }

  /** One kind of alert may not keep the other from going out. */
  private async tryTo(tell: () => Promise<void>) {
    try {
      await tell();
    } catch (error) {
      this.logger.error(`The administrators could not be told what went wrong. ${error}`);
    }
  }

  private async reachDatabase() {
    try {
      this.administrators = await Promise.race([this.findAdministrators(), wait(LONGEST_ANSWER_MS, undefined, { ref: false }).then(() => Promise.reject(new Error("No answer")))]);
      this.awaySince = undefined;
      return true;
    } catch {
      return false;
    }
  }

  private async findAdministrators() {
    // Only the next question tells whether the database is there.
    await this.problems.save().catch(() => undefined);

    return this.prisma.user.findMany({ where: { role: Role.ADMIN }, orderBy: { createdAt: "asc" }, select: { email: true, fullName: true } });
  }

  private async tellItIsAway(now: Date) {
    this.awaySince ??= now;
    const since = this.awaySince.getTime();
    const quietFor = this.saidAwayAt >= since ? DAY_MS : HOUR_MS;

    if (now.getTime() - since < MINUTES_AWAY * MINUTE_MS || now.getTime() - this.saidAwayAt < quietFor) {
      return;
    }

    if (await this.send({ kind: "database-away", since: this.awaySince.toISOString() }, now)) {
      this.saidAwayAt = now.getTime();
    }
  }

  /** Right away, once for each refund and payment, and again while it waits: the cleaner forgets after a week what we told. */
  private async tellAboutMoney(now: Date) {
    const oldestFirst = { orderBy: { createdAt: "asc" }, take: MOST_AT_ONCE } as const;
    const [refunds, payments, unpaid] = await Promise.all([
      this.prisma.refund.findMany({
        where: stuckRefund,
        ...oldestFirst,
        select: { id: true, amountCents: true, providerRef: true, status: true, order: { select: { orderNumber: true, payment: { select: { currency: true } } } } }
      }),
      // Not during a try, because it can still get through.
      this.prisma.payment.findMany({ where: { AND: [stuckWithoutOrder(now), canBeSettled()] }, ...oldestFirst, select: { id: true, amountCents: true, currency: true, refundRef: true } }),
      this.prisma.payment.findMany({
        // Longer ago is old news.
        where: { status: PaymentStatus.FAILED, updatedAt: { gt: new Date(now.getTime() - 2 * DAY_MS) } },
        ...oldestFirst,
        select: { id: true, amountCents: true, currency: true }
      })
    ]);
    // Someone can send a refund again, and then the bank can refuse that one too.
    const stuck = [
      ...refunds.map(({ amountCents, id, order, providerRef, status }) => ({
        about: `refund:${id}:${providerRef ?? ""}`,
        amountCents,
        currency: order.payment?.currency ?? "USD",
        orderNumber: order.orderNumber,
        isRefused: status === RefundStatus.FAILED
      })),
      ...payments.map(({ amountCents, currency, id, refundRef }) => ({ about: `payment:${id}:${refundRef ?? ""}`, amountCents, currency, isRefused: refundRef !== null }))
    ];
    const lost = unpaid.map(({ id, ...payment }) => ({ about: `unpaid:${id}`, ...payment }));

    // Only one server gets each of them back.
    const claimed = await this.prisma.moneyAlert.createManyAndReturn({
      data: [...stuck, ...lost].map(({ about }) => ({ about, createdAt: now })),
      skipDuplicates: true
    });
    const isNew = new Set(claimed.map(({ about }) => about));
    const withoutKey = <T extends { about: string }>(all: T[]) => all.filter(({ about }) => isNew.has(about)).map(({ about: _about, ...one }) => one);

    if (isNew.size && !(await this.send({ kind: "money-alert", stuck: withoutKey(stuck), unpaid: withoutKey(lost) }, now))) {
      await this.prisma.moneyAlert.deleteMany({ where: { about: { in: [...isNew] } } });
    }
  }

  /** The first one right away, and after that everything since then in one email an hour. */
  private async tellAboutProblems(now: Date) {
    const { _max } = await this.prisma.problem.aggregate({ _max: { emailedAt: true } });

    // The one that we told about can be solved by now.
    if (now.getTime() - Math.max(this.saidProblemsAt, _max.emailedAt?.getTime() ?? 0) < HOUR_MS) {
      return;
    }

    const goesOn = { emailedAt: { lt: new Date(now.getTime() - DAY_MS) }, lastAt: { gt: new Date(now.getTime() - DAY_MS / 2) } };
    const problems = await this.prisma.problem.updateManyAndReturn({
      where: { OR: [{ emailedAt: null }, goesOn] },
      data: { emailedAt: now },
      select: { id: true, count: true, kind: true, place: true }
    });

    if (!problems.length) {
      return;
    }

    if (await this.send({ kind: "problem-alert", problems: problems.map(({ id: _id, ...problem }) => problem) }, now)) {
      this.saidProblemsAt = now.getTime();
    } else {
      await this.prisma.problem.updateMany({ where: { id: { in: problems.map(({ id }) => id) } }, data: { emailedAt: null } });
    }
  }

  /** True when at least one administrator gets it. */
  private async send(alert: Alert, now: Date) {
    let isSent = false;

    for (const { email, fullName } of this.administrators) {
      try {
        isSent = (await this.mail.sendQueuedEmail({ ...alert, to: email, recipientName: fullName })) || isSent;
      } catch (error) {
        this.logger.error(`One of the administrators can't get emails. ${error}`);
      }
    }

    if (!isSent) {
      this.waitUntil = now.getTime() + WAIT_AFTER_FAILURE_MS;
    }

    return isSent;
  }
}
