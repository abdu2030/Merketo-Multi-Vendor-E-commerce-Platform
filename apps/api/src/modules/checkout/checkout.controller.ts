import { Body, Controller, Get, Param, Post, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { OptionalAuthGuard } from "../../common/guards/optional-auth.guard";
import { AuthenticatedUser } from "../../common/types/authenticated-user";
import { CartKey, CartOwner, CurrentCartOwner } from "../cart/cart-owner";
import { CheckoutService } from "./checkout.service";
import { CreateCheckoutSessionDto } from "./dto/create-checkout-session.dto";
import { CreateVisitorCheckoutDto } from "./dto/create-visitor-checkout.dto";

@Controller("checkout")
export class CheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Post("sessions")
  @UseGuards(JwtAuthGuard)
  createSession(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateCheckoutSessionDto) {
    return this.checkoutService.createCheckoutSession(user.id, dto.addressId, dto.expected);
  }

  @Post("visitor-sessions")
  createVisitorSession(@CartKey() visitorKey: string | null, @Body() dto: CreateVisitorCheckoutDto) {
    return this.checkoutService.createVisitorCheckoutSession(visitorKey, dto);
  }

  @Get("sessions/:sessionId")
  @UseGuards(OptionalAuthGuard)
  getSession(@CurrentCartOwner() owner: CartOwner, @Param("sessionId") sessionId: string) {
    return this.checkoutService.getCheckoutStatus(owner, sessionId);
  }
}
