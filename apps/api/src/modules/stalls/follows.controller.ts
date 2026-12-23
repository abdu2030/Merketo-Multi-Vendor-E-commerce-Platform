import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Put, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { FollowsService } from "./follows.service";

/** The stalls that the signed-in person follows. Nobody can read or change anyone else's. */
@Controller("follows")
@UseGuards(JwtAuthGuard)
export class FollowsController {
  constructor(private readonly followsService: FollowsService) {}

  @Get()
  getAll(@CurrentUser() user: AuthenticatedUser) {
    return this.followsService.getAll(user.id);
  }

  @Get(":stallId")
  getOne(@CurrentUser() user: AuthenticatedUser, @Param("stallId", ParseCuidPipe) stallId: string) {
    return this.followsService.getOne(user.id, stallId);
  }

  @Put(":stallId")
  follow(@CurrentUser() user: AuthenticatedUser, @Param("stallId", ParseCuidPipe) stallId: string) {
    return this.followsService.follow(user.id, stallId);
  }

  @Delete(":stallId")
  @HttpCode(HttpStatus.OK)
  unfollow(@CurrentUser() user: AuthenticatedUser, @Param("stallId", ParseCuidPipe) stallId: string) {
    return this.followsService.unfollow(user.id, stallId);
  }
}
