import { Controller, Get, Param, Query } from "@nestjs/common";
import { PageQueryDto } from "./dto/page-query.dto";
import { StallsService } from "./stalls.service";

@Controller("stalls")
export class StallsController {
  constructor(private readonly stallsService: StallsService) {}

  @Get()
  getAll(@Query() { page }: PageQueryDto) {
    return this.stallsService.getAll(page);
  }

  @Get(":slug")
  getOne(@Param("slug") slug: string) {
    return this.stallsService.getOne(slug);
  }

  @Get(":slug/reviews")
  getReviews(@Param("slug") slug: string, @Query() { page }: PageQueryDto) {
    return this.stallsService.getReviews(slug, page);
  }
}
