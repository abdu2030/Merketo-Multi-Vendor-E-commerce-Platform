import { Module } from "@nestjs/common";
import { StallOpeningService } from "./stall-opening.service";

@Module({
  providers: [StallOpeningService],
  exports: [StallOpeningService]
})
export class StallOpeningModule {}
