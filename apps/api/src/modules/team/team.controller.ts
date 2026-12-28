import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { AddToTeamDto } from "./dto/add-to-team.dto";
import { TeamService } from "./team.service";

@Controller("admin/team")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get()
  list() {
    return this.team.list();
  }

  @Post()
  @HttpCode(204)
  add(@CurrentUser() admin: AuthenticatedUser, @Body() { email }: AddToTeamDto) {
    return this.team.add(admin.id, email);
  }

  @Delete(":userId")
  @HttpCode(204)
  remove(@CurrentUser() admin: AuthenticatedUser, @Param("userId", ParseCuidPipe) userId: string) {
    return this.team.remove(admin.id, userId);
  }
}
