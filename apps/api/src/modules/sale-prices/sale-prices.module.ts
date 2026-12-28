import { Module } from "@nestjs/common";
import { SalePricesController } from "./sale-prices.controller";
import { SalePricesService } from "./sale-prices.service";

@Module({
  controllers: [SalePricesController],
  providers: [SalePricesService]
})
export class SalePricesModule {}
