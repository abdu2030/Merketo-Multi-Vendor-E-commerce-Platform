import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { Request } from "express";
import { createHash, randomBytes } from "node:crypto";
import { AuthenticatedUser } from "../../common/types/authenticated-user";

export const CART_KEY_HEADER = "X-Cart-Key";

/** An account, or a visitor whose browser holds the key to their cart. The key is null until they have a cart. */
export type CartOwner = { userId: string } | { visitorKey: string | null };

export function createCartKey() {
  return randomBytes(32).toString("base64url");
}

/** Only this is stored, so a copy of the database can't open anyone's cart. */
export function hashCartKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

function readCartKey(request: Request) {
  const key = request.get(CART_KEY_HEADER);

  return key && /^[\w-]{43}$/.test(key) ? key : null;
}

export const CartKey = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  readCartKey(context.switchToHttp().getRequest<Request>())
);

/** Use this behind OptionalAuthGuard. A signed-in person always gets their own cart, whatever key they send. */
export const CurrentCartOwner = createParamDecorator((_data: unknown, context: ExecutionContext): CartOwner => {
  const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();

  return request.user ? { userId: request.user.id } : { visitorKey: readCartKey(request) };
});
