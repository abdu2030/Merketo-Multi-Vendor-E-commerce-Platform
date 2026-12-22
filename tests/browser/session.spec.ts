import { test, expect, APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, web, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const password = randomUUID();
let userId: string;
let email: string;

test.beforeEach(async () => {
  email = "session-" + randomUUID() + "@example.invalid";
  const user = await db.user.create({ data: { email, fullName: "Fixture Visitor", passwordHash: await hash(password, 8) } });
  userId = user.id;
});
test.afterAll(() => db.$disconnect());

function post(request: APIRequestContext, path: string, data: object, accessToken?: string) {
  const headers = { Origin: web, ...(accessToken ? { Authorization: "Bearer " + accessToken } : {}) };
  return request.post(api + path, { headers, data });
}

async function openSession(request: APIRequestContext) {
  const login = await post(request, "/auth/login", { email, password });
  expect(login.ok()).toBeTruthy();
  return (await login.json()).data as { accessToken: string; refreshToken: string };
}

async function renew(request: APIRequestContext, refreshToken: string) {
  const response = await post(request, "/auth/refresh", { refreshToken });
  return { status: response.status(), refreshToken: (await response.json()).data?.refreshToken as string };
}

const activeTokens = () => db.refreshToken.count({ where: { userId, revokedAt: null } });

test("a replaced token ends the whole session once its replacement has been used", async ({ request }) => {
  const { refreshToken: first } = await openSession(request);
  const second = await renew(request, first);
  const third = await renew(request, second.refreshToken);
  expect(third.status).toBe(201);
  expect((await renew(request, first)).status).toBe(401);
  expect(await activeTokens()).toBe(0);
  expect((await renew(request, third.refreshToken)).status).toBe(401);
});

test("a replaced token ends the whole session when it comes back later", async ({ request }) => {
  const { refreshToken: first } = await openSession(request);
  const second = await renew(request, first);
  expect(second.status).toBe(201);
  await db.refreshToken.updateMany({ where: { userId, revokedAt: { not: null } }, data: { revokedAt: new Date(Date.now() - 61_000) } });
  expect((await renew(request, first)).status).toBe(401);
  expect(await activeTokens()).toBe(0);
  expect((await renew(request, second.refreshToken)).status).toBe(401);
});
