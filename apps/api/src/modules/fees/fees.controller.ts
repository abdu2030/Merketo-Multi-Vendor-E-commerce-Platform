import { Controller, Get } from "@nestjs/common";
import { FeesService } from "./fees.service";

/** What selling here costs. Anyone may know before they open a stall. */
@Controller("fees")
export class FeesController {
  constructor(private readonly fees: FeesService) {}

  @Get()
  get() {
    return this.fees.getForSellers();
  }
}
