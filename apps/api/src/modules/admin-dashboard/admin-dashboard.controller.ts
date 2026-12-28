import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AdminDashboardService } from "./admin-dashboard.service";
import { AdminWorkService } from "./admin-work.service";
import { ListWorkDto } from "./dto/list-work.dto";

@Controller("admin/dashboard")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminDashboardController {
  constructor(private readonly adminDashboardService: AdminDashboardService) {}

  @Get("stats")
  getStats() {
    return this.adminDashboardService.getStats();
  }
}

@Controller("admin/work")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminWorkController {
  constructor(private readonly work: AdminWorkService) {}

  @Get()
  list(@Query() query: ListWorkDto) {
    return this.work.list(query);
  }
}
