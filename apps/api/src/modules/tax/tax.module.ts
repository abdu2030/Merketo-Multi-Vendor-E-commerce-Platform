import { Module } from "@nestjs/common";
import { AdminTaxController } from "./admin-tax.controller";
import { TaxRatesService } from "./tax-rates.service";

@Module({
  controllers: [AdminTaxController],
  providers: [TaxRatesService]
})
export class TaxModule {}
