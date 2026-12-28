import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { CloseAccountService } from "./close-account.service";
import { AddressDto } from "./dto/address.dto";
import { CloseAccountDto } from "./dto/close-account.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import { UsersService } from "./users.service";

@Controller("users")
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly closeAccount: CloseAccountService
  ) {}

  @Get("profile")
  profile(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getProfile(user.id);
  }

  @Put("profile")
  updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(user.id, dto);
  }

  @Post("profile/close")
  @HttpCode(204)
  close(@CurrentUser() user: AuthenticatedUser, @Body() { password }: CloseAccountDto) {
    return this.closeAccount.close(user.id, password);
  }

  @Get("addresses")
  getAddresses(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getAddresses(user.id);
  }

  @Post("addresses")
  createAddress(@CurrentUser() user: AuthenticatedUser, @Body() dto: AddressDto) {
    return this.usersService.createAddress(user.id, dto);
  }

  @Put("addresses/:addressId")
  updateAddress(@CurrentUser() user: AuthenticatedUser, @Param("addressId", ParseCuidPipe) addressId: string, @Body() dto: AddressDto) {
    return this.usersService.updateAddress(user.id, addressId, dto);
  }

  @Delete("addresses/:addressId")
  @HttpCode(204)
  deleteAddress(@CurrentUser() user: AuthenticatedUser, @Param("addressId", ParseCuidPipe) addressId: string) {
    return this.usersService.deleteAddress(user.id, addressId);
  }

  @Patch("addresses/:addressId/default")
  setDefaultAddress(@CurrentUser() user: AuthenticatedUser, @Param("addressId", ParseCuidPipe) addressId: string) {
    return this.usersService.setDefaultAddress(user.id, addressId);
  }
}
