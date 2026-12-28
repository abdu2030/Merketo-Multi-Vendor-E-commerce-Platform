import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { Request } from "express";
import { AuthenticatedUser } from "../types/authenticated-user";
import { JwtTokenService } from "../../modules/auth/jwt-token.service";
import { PrismaService } from "../../modules/prisma/prisma.service";

type AuthenticatedRequest = Request & {
  user?: AuthenticatedUser;
};

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtTokenService: JwtTokenService,
    private readonly prisma: PrismaService
  ) {}

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractBearerToken(request);

    if (!token) {
      throw new UnauthorizedException("Authentication token is required.");
    }

    request.user = this.jwtTokenService.verifyAccessToken(token);

    // Reading brings back nothing about someone who left, so only what changes something has to look.
    return request.method === "GET" || request.method === "HEAD" ? true : this.isOpen(request.user.id);
  }

  /** An access token still works for some minutes after someone closed their account on another device. This answer makes that device renew it, which ends the session there. */
  private async isOpen(id: string) {
    if (!(await this.prisma.user.count({ where: { id, closedAt: null } }))) {
      throw new UnauthorizedException("Invalid authentication token.");
    }

    return true;
  }

  private extractBearerToken(request: Request) {
    const authorization = request.headers.authorization;

    if (!authorization) {
      return null;
    }

    const [scheme, token] = authorization.split(" ");

    return scheme?.toLowerCase() === "bearer" && token ? token : null;
  }
}
