import { Body, Controller, Headers, HttpCode, Post } from "@nestjs/common";
import { NoteVisitDto } from "./dto/note-visit.dto";
import { isRobot, toSource } from "./visit-source";
import { VisitsService } from "./visits.service";

/** The shop's own count of visits. Nothing about the visitor is kept, so there is nobody to ask for permission. */
@Controller("visits")
export class VisitsController {
  constructor(private readonly visits: VisitsService) {}

  @Post()
  @HttpCode(204)
  async note(@Body() { from }: NoteVisitDto, @Headers("user-agent") browser?: string) {
    if (!isRobot(browser)) {
      await this.visits.note(toSource(from));
    }
  }
}
