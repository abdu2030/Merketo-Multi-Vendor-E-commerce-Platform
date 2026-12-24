import { MiddlewareConsumer, Module, NestModule, RequestMethod } from "@nestjs/common";
import { limitEachAddress } from "../../common/middleware/rate-limit.middleware";
import { SharedRateCounter } from "../../common/middleware/shared-rate-counter";
import { AdminDiscountsController } from "./admin-discounts.controller";
import { DiscountCodesService } from "./discount-codes.service";
import { SellerDiscountsController } from "./seller-discounts.controller";

const MOST_SAVES_AN_HOUR = 100;

@Module({
  controllers: [SellerDiscountsController, AdminDiscountsController],
  providers: [DiscountCodesService]
})
export class DiscountsModule implements NestModule {
  constructor(private readonly shared: SharedRateCounter) {}

  /** That a code is already taken says that it exists, so sellers can't try names forever either. */
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(limitEachAddress(this.shared, "save-discount-code", MOST_SAVES_AN_HOUR))
      .forRoutes({ path: "seller/store/discounts", method: RequestMethod.POST }, { path: "seller/store/discounts/:id", method: RequestMethod.PUT });
  }
}
