import { Body, Controller, Get, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { UpdateFeesDto } from "./dto/update-fees.dto";
import { FeesService } from "./fees.service";

@Controller("admin/fees")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminFeesController {
  constructor(private readonly fees: FeesService) {}

  @Get()
  get() {
    return this.fees.get();
  }

  @Put()
  replace(@CurrentUser() admin: AuthenticatedUser, @Body() dto: UpdateFeesDto) {
    return this.fees.replace(admin.id, dto);
  }
}
