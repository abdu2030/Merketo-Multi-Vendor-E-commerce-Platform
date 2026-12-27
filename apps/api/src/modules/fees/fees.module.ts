import { Module } from "@nestjs/common";
import { AdminFeesController } from "./admin-fees.controller";
import { FeesService } from "./fees.service";

@Module({
  controllers: [AdminFeesController],
  providers: [FeesService]
})
export class FeesModule {}
