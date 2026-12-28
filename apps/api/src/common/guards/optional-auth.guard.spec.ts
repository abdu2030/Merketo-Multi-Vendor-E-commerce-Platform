import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { OptionalAuthGuard } from "./optional-auth.guard";

describe("OptionalAuthGuard", () => {
  const user = { id: "buyer_1", role: "BUYER" };
  const verifyAccessToken = jest.fn((token: string) => {
    if (token !== "valid") {
      throw new UnauthorizedException("Authentication token has expired.");
    }

    return user;
  });
  const check = (headers: Record<string, string>) => {
    const request: { headers: Record<string, string>; method: string; user?: unknown } = { headers, method: "GET" };
    const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;

    return { allowed: new OptionalAuthGuard({ verifyAccessToken } as never, {} as never).canActivate(context), user: request.user };
  };

  it("lets a visitor through without a user, and a signed-in person through as themselves", () => {
    expect(check({})).toEqual({ allowed: true, user: undefined });
    expect(check({ authorization: "Bearer valid" })).toEqual({ allowed: true, user });
  });

  it("refuses an expired or unreadable sign-in instead of treating the person as a visitor", () => {
    expect(() => check({ authorization: "Bearer expired" })).toThrow("Authentication token has expired.");
    expect(() => check({ authorization: "something else" })).toThrow(UnauthorizedException);
  });
});
