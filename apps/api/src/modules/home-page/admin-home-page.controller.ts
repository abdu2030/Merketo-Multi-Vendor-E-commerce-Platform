import { Body, Controller, Get, Param, Post, Put, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { AdminHomePageService } from "./admin-home-page.service";
import { AddPhotoDto, HomeRevisionDto, SaveHomeDraftDto } from "./dto/home-content.dto";

@Controller("admin/home")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminHomePageController {
  constructor(private readonly adminHomePageService: AdminHomePageService) {}

  @Get()
  getEditor() {
    return this.adminHomePageService.getEditor();
  }

  @Get("preview")
  getPreview() {
    return this.adminHomePageService.getPreview();
  }

  @Get("preview/collections/:slug")
  getCollectionPreview(@Param("slug") slug: string) {
    return this.adminHomePageService.getCollectionPreview(slug);
  }

  @Put("draft")
  saveDraft(@Body() { content, revision }: SaveHomeDraftDto) {
    return this.adminHomePageService.saveDraft(content, revision);
  }

  @Post("draft/discard")
  discardDraft(@Body() { revision }: HomeRevisionDto) {
    return this.adminHomePageService.discardDraft(revision);
  }

  @Post("publish")
  publish(@CurrentUser() admin: AuthenticatedUser, @Body() { revision }: HomeRevisionDto) {
    return this.adminHomePageService.publish(revision, admin.id);
  }

  @Post("photos")
  addPhoto(@CurrentUser() admin: AuthenticatedUser, @Body() { file }: AddPhotoDto) {
    return this.adminHomePageService.addPhoto(file, admin.id);
  }
}
