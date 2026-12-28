import { ConsoleLogger } from "@nestjs/common";
import { readLog } from "./describe-problem";
import { ProblemsService } from "./problems.service";

/** Whatever any part of the API writes to its log as a mistake is a problem for the administrators too, so nothing has to say it twice. */
export class ProblemLogger extends ConsoleLogger {
  constructor(private readonly problems: ProblemsService) {
    super();
  }

  override error(message: unknown, ...rest: unknown[]) {
    super.error(message, ...rest);
    this.keep(message, rest);
  }

  override fatal(message: unknown, ...rest: unknown[]) {
    super.fatal(message, ...rest);
    this.keep(message, rest);
  }

  private keep(message: unknown, rest: unknown[]) {
    // Nest puts the name of the class that says it at the end.
    const context = rest.at(-1);
    const mistake = readLog(message, typeof context === "string" ? context : undefined);

    if (mistake) {
      this.problems.note(mistake);
    }
  }
}
