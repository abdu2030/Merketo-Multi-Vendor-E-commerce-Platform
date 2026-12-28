import { ExecutionContext, Injectable } from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "./jwt-auth.guard";

/**
 * Lets visitors through. Someone who sends a sign-in still needs a valid one: if an expired sign-in
 * counted as a visit, the website would show an empty cart instead of renewing it.
 */
@Injectable()
export class OptionalAuthGuard extends JwtAuthGuard {
  canActivate(context: ExecutionContext) {
    const { headers } = context.switchToHttp().getRequest<Request>();

    return headers.authorization ? super.canActivate(context) : true;
  }
}
