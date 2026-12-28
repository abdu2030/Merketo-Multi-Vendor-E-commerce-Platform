import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { StockAlertsService } from "./stock-alerts.service";

const CHECK_INTERVAL_MS = 5 * 60_000;

/** Emails people when something is back in stock. */
@Injectable()
export class StockAlertsSender implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(StockAlertsSender.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(private readonly stockAlerts: StockAlertsService) {}

  onApplicationBootstrap() {
    // Run at startup too, because a host that sleeps when idle may have missed a few.
    void this.check();
    this.timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async check() {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;

    try {
      await this.stockAlerts.sendDue();
    } catch {
      this.logger.error("Stock alerts could not be checked. Trying again on the next run.");
    } finally {
      this.isRunning = false;
    }
  }
}
