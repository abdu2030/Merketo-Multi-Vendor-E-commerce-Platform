import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { OptionalAuthGuard } from "../../common/guards/optional-auth.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { CartKey, CartOwner, CurrentCartOwner } from "./cart-owner";
import { CartService } from "./cart.service";
import { CartDeliveryQueryDto } from "./dto/cart-delivery-query.dto";
import { CartDiscountQueryDto } from "./dto/cart-discount-query.dto";
import { AddCartItemDto } from "./dto/add-cart-item.dto";
import { BuyAgainDto } from "./dto/buy-again.dto";
import { UpdateCartItemDto } from "./dto/update-cart-item.dto";

@Controller("cart")
@UseGuards(OptionalAuthGuard)
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  getCart(@CurrentCartOwner() owner: CartOwner) {
    return this.cartService.getCart(owner);
  }

  @Get("summary")
  getCartSummary(@CurrentCartOwner() owner: CartOwner) {
    return this.cartService.getCartSummary(owner);
  }

  @Get("delivery")
  getDelivery(@CurrentCartOwner() owner: CartOwner, @Query() { deliverTo }: CartDeliveryQueryDto) {
    return this.cartService.getDelivery(owner, deliverTo);
  }

  @Get("discount")
  getDiscount(@CurrentCartOwner() owner: CartOwner, @Query() { code, deliverTo }: CartDiscountQueryDto) {
    return this.cartService.getDiscount(owner, code, deliverTo);
  }

  @Get("count")
  getCartCount(@CurrentCartOwner() owner: CartOwner) {
    return this.cartService.getCartCount(owner);
  }

  @Post("merge")
  @UseGuards(JwtAuthGuard)
  mergeVisitorCart(@CurrentUser() user: AuthenticatedUser, @CartKey() visitorKey: string | null) {
    return this.cartService.mergeVisitorCart(user.id, visitorKey);
  }

  @Post("items")
  addItem(@CurrentCartOwner() owner: CartOwner, @Body() dto: AddCartItemDto) {
    return this.cartService.addItem(owner, dto);
  }

  @Post("again")
  @HttpCode(200)
  buyAgain(@CurrentCartOwner() owner: CartOwner, @Body() dto: BuyAgainDto) {
    return this.cartService.buyAgain(owner, dto);
  }

  @Patch("items/:itemId")
  updateItem(
    @CurrentCartOwner() owner: CartOwner,
    @Param("itemId", ParseCuidPipe) itemId: string,
    @Body() dto: UpdateCartItemDto
  ) {
    return this.cartService.updateItem(owner, itemId, dto);
  }

  @Delete("items/:itemId")
  removeItem(@CurrentCartOwner() owner: CartOwner, @Param("itemId", ParseCuidPipe) itemId: string) {
    return this.cartService.removeItem(owner, itemId);
  }

  @Delete()
  clearCart(@CurrentCartOwner() owner: CartOwner) {
    return this.cartService.clearCart(owner);
  }
}
