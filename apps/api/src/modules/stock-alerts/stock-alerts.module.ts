import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import type { Request } from "express";
import { createRateLimitMiddleware } from "../../common/middleware/rate-limit.middleware";
import { SharedRateCounter } from "../../common/middleware/shared-rate-counter";
import { MailModule } from "../mail/mail.module";
import { PrismaModule } from "../prisma/prisma.module";
import { StockAlertsSender } from "./stock-alerts-sender.service";
import { StockAlertsController } from "./stock-alerts.controller";
import { StockAlertsService } from "./stock-alerts.service";

const MOST_AN_HOUR = 30;

@Module({
  imports: [MailModule, PrismaModule],
  controllers: [StockAlertsController],
  providers: [StockAlertsService, StockAlertsSender]
})
export class StockAlertsModule implements NestModule {
  constructor(private readonly shared: SharedRateCounter) {}

  /** Without this, someone could enter hundreds of other people's addresses, and we would email them all. */
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(
        createRateLimitMiddleware({
          keyGenerator: (request: Request) => `stock-alerts:${request.ip}`,
          max: MOST_AN_HOUR,
          shared: this.shared,
          windowMs: 60 * 60_000
        })
      )
      .forRoutes(StockAlertsController);
  }
}
