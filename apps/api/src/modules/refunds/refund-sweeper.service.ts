import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { RefundSender } from "./refund-sender.service";

const SWEEP_INTERVAL_MS = 10 * 60_000;

/** Money is normally sent the moment someone decides it. This sends what couldn't go then. */
@Injectable()
export class RefundSweeper implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RefundSweeper.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(private readonly sender: RefundSender) {}

  onApplicationBootstrap() {
    // Run at startup too, because a host that sleeps when idle wakes up with refunds waiting.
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
      await this.sender.sendOwed();
    } catch {
      this.logger.error("Refunds could not be sent. Trying again on the next run.");
    } finally {
      this.isRunning = false;
    }
  }
}
