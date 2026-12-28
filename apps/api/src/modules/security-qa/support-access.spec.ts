import { RequestMethod } from "@nestjs/common";
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { Role } from "@prisma/client";
import { readdirSync } from "fs";
import path from "path";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";

const modules = path.join(__dirname, "..");

/** Every address of the API with the roles that may use it, as the guards see them. */
function listRoutes() {
  const files = readdirSync(modules, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".controller.ts"));

  return files.flatMap((file) =>
    Object.values(jest.requireActual<Record<string, unknown>>(path.join(modules, file))).flatMap((controller) => {
      if (typeof controller !== "function" || Reflect.getMetadata(PATH_METADATA, controller) === undefined) {
        return [];
      }

      const handlers = Object.getOwnPropertyNames(controller.prototype).map((name) => controller.prototype[name]);

      return handlers
        .filter((handler) => typeof handler === "function" && Reflect.getMetadata(METHOD_METADATA, handler) !== undefined)
        .map((handler) => ({
          guards: [controller, handler].flatMap((one) => (Reflect.getMetadata(GUARDS_METADATA, one) ?? []) as unknown[]),
          roles: (Reflect.getMetadata(ROLES_KEY, handler) ?? Reflect.getMetadata(ROLES_KEY, controller)) as Role[] | undefined,
          route: `${RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler)]} ${Reflect.getMetadata(PATH_METADATA, controller)}/${Reflect.getMetadata(PATH_METADATA, handler)}`.replace(/\/+$/, "")
        }));
    })
  );
}

describe("What support staff can do", () => {
  const routes = listRoutes();

  it("lets them look up orders and messages, and nothing else", () => {
    expect(routes.length).toBeGreaterThan(100);
    expect(routes.filter(({ roles }) => roles?.includes(Role.SUPPORT)).map(({ route }) => route).sort()).toEqual([
      "GET admin/chats",
      "GET admin/chats/:chatId",
      "GET admin/orders",
      "GET admin/orders/:id",
      "GET admin/returns/:returnId/messages"
    ]);
  });

  it("checks the role wherever a route names one", () => {
    const named = routes.filter(({ roles }) => roles?.length);

    expect(named.length).toBeGreaterThan(50);
    expect(named.filter(({ guards }) => guards.indexOf(JwtAuthGuard) !== 0 || !guards.includes(RolesGuard)).map(({ route }) => route)).toEqual([]);
  });

  it("keeps everything else about running the marketplace for administrators", () => {
    const others = routes.filter(({ roles, route }) => / admin\//.test(route) && !roles?.includes(Role.SUPPORT));

    expect(others.length).toBeGreaterThan(30);
    expect(others.filter(({ roles }) => roles?.join() !== Role.ADMIN)).toEqual([]);
  });
});
