import { MiddlewareConsumer, Module, NestModule, RequestMethod } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { limitEachAddress } from "../../common/middleware/rate-limit.middleware";
import { SharedRateCounter } from "../../common/middleware/shared-rate-counter";
import { CartModule } from "../cart/cart.module";
import { PrismaModule } from "../prisma/prisma.module";
import { CheckoutController } from "./checkout.controller";
import { CheckoutWebhookController } from "./checkout-webhook.controller";
import { CheckoutService } from "./checkout.service";
import { CheckoutSweeper } from "./checkout-sweeper.service";

// A shopper tries one or two, and someone guessing needs millions. Every change to the cart or the country asks again.
const MOST_CODE_CHECKS_AN_HOUR = 300;
// Whole neighbourhoods can share one address on a mobile network, so this is far more than one shopper needs.
const MOST_VISITOR_CHECKOUTS_AN_HOUR = 60;

@Module({
  imports: [PrismaModule, CartModule],
  controllers: [CheckoutController, CheckoutWebhookController],
  providers: [CheckoutService, CheckoutSweeper]
})
export class CheckoutModule implements NestModule {
  constructor(private readonly shared: SharedRateCounter) {}

  configure(consumer: MiddlewareConsumer) {
    // A checkout takes things off the shelf for half an hour. Without an account, only this keeps someone from emptying it.
    consumer
      .apply(limitEachAddress(this.shared, "visitor-checkout", MOST_VISITOR_CHECKOUTS_AN_HOUR))
      .forRoutes({ path: "checkout/visitor-sessions", method: RequestMethod.POST });
    // Both say whether a discount code exists.
    const limitCodes = limitEachAddress(this.shared, "discount-code", MOST_CODE_CHECKS_AN_HOUR);

    consumer.apply(limitCodes).forRoutes({ path: "cart/discount", method: RequestMethod.GET });
    consumer
      // Someone who guesses codes must not keep their neighbours from paying without one.
      .apply((request: Request, response: Response, next: NextFunction) => (request.body?.discountCode ? limitCodes(request, response, next) : next()))
      .forRoutes({ path: "checkout/sessions", method: RequestMethod.POST });
  }
}
