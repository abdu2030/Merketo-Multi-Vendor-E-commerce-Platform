import { MiddlewareConsumer, Module, NestModule, RequestMethod } from "@nestjs/common";
import type { Request } from "express";
import { createRateLimitMiddleware } from "../../common/middleware/rate-limit.middleware";
import { SharedRateCounter } from "../../common/middleware/shared-rate-counter";
import { CartModule } from "../cart/cart.module";
import { PrismaModule } from "../prisma/prisma.module";
import { CheckoutController } from "./checkout.controller";
import { CheckoutWebhookController } from "./checkout-webhook.controller";
import { CheckoutService } from "./checkout.service";
import { CheckoutSweeper } from "./checkout-sweeper.service";

// Whole neighbourhoods can share one address on a mobile network, so this is far more than one shopper needs.
const MOST_VISITOR_CHECKOUTS_AN_HOUR = 60;

@Module({
  imports: [PrismaModule, CartModule],
  controllers: [CheckoutController, CheckoutWebhookController],
  providers: [CheckoutService, CheckoutSweeper]
})
export class CheckoutModule implements NestModule {
  constructor(private readonly shared: SharedRateCounter) {}

  /** A checkout takes things off the shelf for half an hour. Without an account, only this keeps someone from emptying it. */
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(
        createRateLimitMiddleware({
          keyGenerator: (request: Request) => `visitor-checkout:${request.ip}`,
          max: MOST_VISITOR_CHECKOUTS_AN_HOUR,
          shared: this.shared,
          windowMs: 60 * 60_000
        })
      )
      .forRoutes({ path: "checkout/visitor-sessions", method: RequestMethod.POST });
  }
}
