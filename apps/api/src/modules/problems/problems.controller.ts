import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ProblemKind, Role } from "@prisma/client";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { PageQueryDto } from "../stalls/dto/page-query.dto";
import { leaveOutWho, shorten } from "./describe-problem";
import { ReportProblemDto } from "./dto/report-problem.dto";
import { ProblemsService } from "./problems.service";

/** For pages that broke, in someone's browser or on the web server. */
@Controller("problems")
export class ProblemsController {
  constructor(private readonly problems: ProblemsService) {}

  @Post()
  @HttpCode(204)
  report(@Body() { message, page }: ReportProblemDto) {
    this.problems.note({ kind: ProblemKind.PAGE, place: leaveOutWho(page), message: shorten(message, "") });
  }
}

@Controller("admin/problems")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminProblemsController {
  constructor(private readonly problems: ProblemsService) {}

  @Get()
  list(@Query() { page }: PageQueryDto) {
    return this.problems.list(page);
  }

  @Delete(":id")
  @HttpCode(204)
  solve(@Param("id") id: string) {
    return this.problems.solve(id);
  }
}
