import { Controller, Get, Param, ParseEnumPipe, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { ReportQueryDto } from "./dto/report-query.dto";
import { ReportFile, ReportsService } from "./reports.service";

@Controller("admin/reports")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  get(@Query() query: ReportQueryDto) {
    return this.reports.get(query);
  }

  @Get("files/:file")
  getFile(@Param("file", new ParseEnumPipe(ReportFile)) file: ReportFile, @Query() query: ReportQueryDto) {
    return this.reports.getFile(file, query);
  }
}
