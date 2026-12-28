import { Module } from "@nestjs/common";
import { AdminFeesController } from "./admin-fees.controller";
import { FeesController } from "./fees.controller";
import { FeesService } from "./fees.service";

@Module({
  controllers: [AdminFeesController, FeesController],
  providers: [FeesService]
})
export class FeesModule {}
