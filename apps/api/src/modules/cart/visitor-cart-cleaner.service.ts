import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const HOUR_MS = 60 * 60_000;
const KEPT_FOR_MS = 60 * 24 * HOUR_MS;

/** Nobody can tell us that a visitor won't be back, so their cart goes when it hasn't changed for 60 days. */
@Injectable()
export class VisitorCartCleaner implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(VisitorCartCleaner.name);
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
    const keptSince = new Date(now - KEPT_FOR_MS);

    try {
      await this.prisma.cart.deleteMany({
        where: { userId: null, updatedAt: { lt: keptSince }, items: { none: { updatedAt: { gte: keptSince } } } }
      });
    } catch {
      this.logger.error("Old visitor carts could not be removed. Trying again on the next run.");
    }
  }
}
