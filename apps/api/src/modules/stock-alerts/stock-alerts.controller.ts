import { Body, Controller, Post } from "@nestjs/common";
import { AskForStockAlertDto } from "./dto/ask-for-stock-alert.dto";
import { StockAlertsService } from "./stock-alerts.service";

/** Open to everyone: people can ask for an email without an account. */
@Controller("stock-alerts")
export class StockAlertsController {
  constructor(private readonly stockAlertsService: StockAlertsService) {}

  @Post()
  ask(@Body() dto: AskForStockAlertDto) {
    return this.stockAlertsService.ask(dto);
  }
}
