import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const HOUR_MS = 3_600_000;
/** A little more than the longest report. */
const KEPT_FOR_MS = 400 * 24 * HOUR_MS;

/** What people looked for in vain more than a year ago says nothing about what to sell now. */
@Injectable()
export class EmptySearchCleaner implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(EmptySearchCleaner.name);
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
    try {
      await this.prisma.emptySearch.deleteMany({ where: { hour: { lt: new Date(now - KEPT_FOR_MS) } } });
    } catch {
      this.logger.error("Old searches could not be removed. Trying again on the next run.");
    }
  }
}
