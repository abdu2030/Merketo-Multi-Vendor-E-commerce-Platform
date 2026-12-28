import { MiddlewareConsumer, Module, NestModule, RequestMethod } from "@nestjs/common";
import { limitEachAddress } from "../../common/middleware/rate-limit.middleware";
import { SharedRateCounter } from "../../common/middleware/shared-rate-counter";
import { AdminProblemsController, ProblemsController } from "./problems.controller";
import { AlertMailer } from "./alert-mailer.service";
import { ProblemsService } from "./problems.service";

/** Of pages that broke. Our own web server is one address as well. */
const MOST_REPORTS_AN_HOUR = 30;

@Module({
  controllers: [AdminProblemsController, ProblemsController],
  providers: [AlertMailer, ProblemsService]
})
export class ProblemsModule implements NestModule {
  constructor(private readonly shared: SharedRateCounter) {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(limitEachAddress(this.shared, "report-problem", MOST_REPORTS_AN_HOUR)).forRoutes({ path: "problems", method: RequestMethod.POST });
  }
}
