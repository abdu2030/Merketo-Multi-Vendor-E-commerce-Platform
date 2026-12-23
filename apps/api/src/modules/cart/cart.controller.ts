import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { OptionalAuthGuard } from "../../common/guards/optional-auth.guard";
import { ParseCuidPipe } from "../../common/validation/cuid";
import { CartOwner, CurrentCartOwner } from "./cart-owner";
import { CartService } from "./cart.service";
import { AddCartItemDto } from "./dto/add-cart-item.dto";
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

  @Get("count")
  getCartCount(@CurrentCartOwner() owner: CartOwner) {
    return this.cartService.getCartCount(owner);
  }

  @Post("items")
  addItem(@CurrentCartOwner() owner: CartOwner, @Body() dto: AddCartItemDto) {
    return this.cartService.addItem(owner, dto);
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
