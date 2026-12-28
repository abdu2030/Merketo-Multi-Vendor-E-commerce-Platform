import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A little more than the longest report. */
const NUMBERS_KEPT_FOR_DAYS = 400;
/** Whatever hasn't happened for so long is over, also when nobody said that they solved it. */
const PROBLEMS_KEPT_FOR_DAYS = 30;
/** Money that still waits after this is worth another email. */
const MONEY_REMINDER_DAYS = 7;

/** Takes away what nobody looks at any more. */
@Injectable()
export class OldRecordsCleaner implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OldRecordsCleaner.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    void this.clean();
    this.timer = setInterval(() => void this.clean(), 12 * HOUR_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async clean(now = Date.now()) {
    const before = (days: number) => ({ lt: new Date(now - days * DAY_MS) });

    try {
      await this.prisma.emptySearch.deleteMany({ where: { hour: before(NUMBERS_KEPT_FOR_DAYS) } });
      await this.prisma.visit.deleteMany({ where: { hour: before(NUMBERS_KEPT_FOR_DAYS) } });
      await this.prisma.problem.deleteMany({ where: { lastAt: before(PROBLEMS_KEPT_FOR_DAYS) } });
      await this.prisma.moneyAlert.deleteMany({ where: { createdAt: before(MONEY_REMINDER_DAYS) } });
    } catch {
      this.logger.error("Old records could not be removed. Trying again on the next run.");
    }
  }
}
