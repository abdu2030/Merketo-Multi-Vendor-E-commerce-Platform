import { Module } from "@nestjs/common";
import { SellerDeliveryController } from "./seller-delivery.controller";
import { SellerDeliveryService } from "./seller-delivery.service";

@Module({
  controllers: [SellerDeliveryController],
  providers: [SellerDeliveryService]
})
export class DeliveryModule {}
