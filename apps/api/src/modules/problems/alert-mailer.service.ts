import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Role } from "@prisma/client";
import { setTimeout as wait } from "node:timers/promises";
import { MailService } from "../mail/mail.service";
import { QueuedEmailJob } from "../mail/mail.types";
import { PrismaService } from "../prisma/prisma.service";
import { ProblemsService } from "./problems.service";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** One bad minute isn't worth an email. */
const MINUTES_AWAY = 3;
const LONGEST_ANSWER_MS = 20_000;
const WAIT_AFTER_FAILURE_MS = 10 * MINUTE_MS;

type Without<Job> = Job extends unknown ? Omit<Job, "to" | "recipientName"> : never;
type Alert = Without<Extract<QueuedEmailJob, { kind: "database-away" | "problem-alert" }>>;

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
        await this.tryTo(() => this.tellAboutProblems(now));
      } else {
        await this.tellItIsAway(now);
      }
    } finally {
      this.isRunning = false;
    }
  }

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
