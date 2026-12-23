import { Controller, Get, Param } from "@nestjs/common";
import { HomePageService } from "./home-page.service";

@Controller("home")
export class HomePageController {
  constructor(private readonly homePageService: HomePageService) {}

  @Get()
  getPublished() {
    return this.homePageService.getPublished();
  }

  @Get("collections/:slug")
  getCollection(@Param("slug") slug: string) {
    return this.homePageService.getCollection(slug);
  }
}
