import { Module } from "@nestjs/common";
import { StallOpeningModule } from "../stalls/stall-opening.module";
import { SellerDeliveryController } from "./seller-delivery.controller";
import { SellerDeliveryService } from "./seller-delivery.service";

@Module({
  imports: [StallOpeningModule],
  controllers: [SellerDeliveryController],
  providers: [SellerDeliveryService]
})
export class DeliveryModule {}
