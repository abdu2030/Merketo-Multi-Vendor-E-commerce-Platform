import { Module } from "@nestjs/common";
import { AdminDiscountsController } from "./admin-discounts.controller";
import { DiscountCodesService } from "./discount-codes.service";
import { SellerDiscountsController } from "./seller-discounts.controller";

@Module({
  controllers: [SellerDiscountsController, AdminDiscountsController],
  providers: [DiscountCodesService]
})
export class DiscountsModule {}
