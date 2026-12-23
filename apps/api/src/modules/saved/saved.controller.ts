import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { SaveProductsDto } from "./dto/save-products.dto";
import { SavedService } from "./saved.service";

/** What the signed-in person saved. Nobody can read or change anyone else's list. */
@Controller("saved")
@UseGuards(JwtAuthGuard)
export class SavedController {
  constructor(private readonly savedService: SavedService) {}

  @Get()
  getAll(@CurrentUser() user: AuthenticatedUser) {
    return this.savedService.getAll(user.id);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  add(@CurrentUser() user: AuthenticatedUser, @Body() dto: SaveProductsDto) {
    return this.savedService.add(user.id, dto.productIds);
  }

  @Delete(":productId")
  @HttpCode(HttpStatus.OK)
  remove(@CurrentUser() user: AuthenticatedUser, @Param("productId", ParseCuidPipe) productId: string) {
    return this.savedService.remove(user.id, productId);
  }
}
