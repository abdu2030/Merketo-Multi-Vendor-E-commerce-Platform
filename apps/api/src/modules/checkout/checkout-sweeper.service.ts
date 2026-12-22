import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { CheckoutService } from "./checkout.service";

const SWEEP_INTERVAL_MS = 10 * 60_000;

/** Stripe's messages normally settle a checkout. This catches the ones that never arrive. */
@Injectable()
export class CheckoutSweeper implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CheckoutSweeper.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(private readonly checkout: CheckoutService) {}

  onApplicationBootstrap() {
    // Run at startup too, because a host that sleeps when idle wakes up with checkouts overdue.
    void this.sweep();
    this.timer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async sweep() {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;

    try {
      await this.checkout.settleOverdueCheckouts();
    } catch {
      this.logger.error("Overdue checkouts could not be settled. Trying again on the next run.");
    } finally {
      this.isRunning = false;
    }
  }
}
