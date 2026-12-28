// Who is in the team, how support staff sign in, and what they see.
// These tests run the compiled code against a real PostgreSQL database.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { hash } = require("bcryptjs");

const { RolesGuard } = require("../apps/api/dist/common/guards/roles.guard");
const { AdminOrdersService } = require("../apps/api/dist/modules/admin-orders/admin-orders.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { AuthService } = require("../apps/api/dist/modules/auth/auth.service");
const { EmailActionRateLimitService } = require("../apps/api/dist/modules/auth/email-action-rate-limit.service");
const { JwtTokenService } = require("../apps/api/dist/modules/auth/jwt-token.service");
const { LoginRateLimitService } = require("../apps/api/dist/modules/auth/login-rate-limit.service");
const { PasswordService } = require("../apps/api/dist/modules/auth/password.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { SellerApplicationsService } = require("../apps/api/dist/modules/seller-applications/seller-applications.service");
const { TeamService } = require("../apps/api/dist/modules/team/team.service");
const { accessSecret, database } = require("./browser/fixture.cjs");

const settings = { DATABASE_URL: database, JWT_ACCESS_SECRET: accessSecret, JWT_REFRESH_SECRET: "team-refresh-" + randomUUID() };
const config = { get: (key) => settings[key] };
const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService(config);
const emails = [];
const emailQueue = { enqueue: async (_id, job) => emails.push(job) };
const tokens = new JwtTokenService(config);
const auth = new AuthService(config, tokens, new PasswordService(), prisma, {}, new LoginRateLimitService(config), emailQueue, new EmailActionRateLimitService());
const team = new TeamService(prisma, new AuditLogsService(prisma), emailQueue);
const orders = new AdminOrdersService(prisma);
const password = "Team-" + randomUUID();
const askForCode = { status: 401, message: "We emailed you a code. Enter it to sign in." };
const badCode = { status: 401, message: /^That code is wrong, or too old/ };

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

async function createUser(data = {}) {
  return db.user.create({ data: { email: randomUUID() + "@example.invalid", fullName: "Meron Helper", passwordHash: await hash(password, 4), emailVerifiedAt: new Date(), ...data } });
}

const admin = createUser({ role: "ADMIN" });
const signIn = ({ email }, otp) => auth.login({ email, password, otp });
const newestCode = ({ email }) => emails.filter(({ kind, to }) => kind === "sign-in-code" && to === email).at(-1).code;

async function signInWithCode(user) {
  await assert.rejects(signIn(user), askForCode);
  return signIn(user, newestCode(user));
}

test("an administrator adds someone, who is signed out and then needs a code from their email", async () => {
  const { id: adminId } = await admin;
  const helper = await createUser();
  const asBuyer = await signIn(helper);
  assert.equal(asBuyer.user.role, "BUYER");

  await team.add(adminId, " " + helper.email.toUpperCase());
  assert.deepEqual(emails.at(-1), { kind: "joined-team", to: helper.email, recipientName: "Meron Helper" });
  assert.deepEqual((await team.list()).people.filter(({ id }) => id === helper.id), [{ id: helper.id, fullName: "Meron Helper", email: helper.email, role: "SUPPORT" }]);
  await assert.rejects(team.add(adminId, helper.email), { status: 409, message: "They are in the team already." });
  await assert.rejects(auth.refresh(asBuyer.refreshToken), { status: 401, message: "Invalid refresh token." });

  const { accessToken, refreshToken, user } = await signInWithCode(helper);
  assert.equal(user.role, "SUPPORT");
  assert.equal(tokens.verifyAccessToken(accessToken).role, "SUPPORT");
  assert.equal((await auth.refresh(refreshToken)).user.role, "SUPPORT");
  const log = await db.auditLog.findFirstOrThrow({ where: { entityId: helper.id } });
  assert.deepEqual([log.action, log.actorUserId], ["SUPPORT_ROLE_GIVEN", adminId]);
});

test("a code works once, for 10 minutes, and only the newest one", async () => {
  const helper = await createUser({ role: "SUPPORT" });
  await assert.rejects(signIn(helper), askForCode);
  const first = newestCode(helper);
  assert.match(first, /^\d{6}$/);
  assert.notEqual((await db.user.findUniqueOrThrow({ where: { id: helper.id } })).signInCodeHash, first);
  await assert.rejects(signIn(helper), askForCode);
  const second = newestCode(helper);
  if (first !== second) await assert.rejects(signIn(helper, first), badCode);
  await signIn(helper, second);
  await assert.rejects(signIn(helper, second), badCode);

  await assert.rejects(signIn(helper), askForCode);
  await db.user.update({ where: { id: helper.id }, data: { signInCodeExpiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(signIn(helper, newestCode(helper)), badCode);

  // Three emails in a quarter of an hour are enough. Signing in began a new count.
  await assert.rejects(signIn(helper), askForCode);
  await assert.rejects(signIn(helper), askForCode);
  const count = emails.length;
  await assert.rejects(signIn(helper), { status: 401, message: /^Use the newest code that we emailed you/ });
  await signIn(helper, newestCode(helper));

  for (let sent = 0; sent < 3; sent += 1) await assert.rejects(signIn(helper), askForCode);
  await db.user.update({ where: { id: helper.id }, data: { signInCodeExpiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(signIn(helper), { status: 429 });
  assert.equal(emails.length, count + 3);

  // A wrong password sends nothing.
  await assert.rejects(auth.login({ email: helper.email, password: "Wrong-password-1" }), { status: 401, message: "Invalid email or password." });
  assert.equal(emails.length, count + 3);

  // Whoever chooses a new password isn't kept out by the codes that someone else asked for.
  await auth.requestPasswordReset(helper.email);
  await auth.resetPassword({ token: new URL(emails.at(-1).actionUrl).searchParams.get("token"), newPassword: password });
  await assert.rejects(signIn(helper), askForCode);
});

test("nobody can try many codes, also not at the same moment", async () => {
  const helper = await createUser({ role: "SUPPORT" });
  await assert.rejects(signIn(helper), askForCode);
  const code = newestCode(helper);
  const wrong = Array.from({ length: 12 }, (_, index) => String((Number(code) + 1 + index) % 1_000_000).padStart(6, "0"));
  const guesses = await Promise.allSettled(wrong.map((guess) => signIn(helper, guess)));
  assert.deepEqual([401, 429].map((status) => guesses.filter(({ reason }) => reason.status === status).length), [5, 7]);
  await assert.rejects(signIn(helper, code), { status: 429 });
});

test("a password alone never leads to the orders", async () => {
  // Someone who signs in at the very moment that they are added still gets the session of a buyer.
  const helper = await createUser();
  const { refreshToken } = await signIn(helper);
  await db.user.update({ where: { id: helper.id }, data: { role: "SUPPORT" } });
  await assert.rejects(auth.refresh(refreshToken), { status: 401, message: "Sign in with a code from your email." });
});

test("only a buyer with a confirmed address and no stall can join", async () => {
  const { id: adminId } = await admin;
  const refused = async (data, message) => {
    const user = await createUser(data);
    await assert.rejects(team.add(adminId, user.email), { status: 409, message });
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).role, data.role ?? "BUYER");
  };

  await assert.rejects(team.add(adminId, "nobody-" + randomUUID() + "@example.invalid"), { status: 404 });
  await refused({ emailVerifiedAt: null }, /haven’t confirmed their email address/);
  await refused({ role: "SELLER" }, /have a stall/);
  await refused({ role: "PENDING_SELLER" }, /have a stall/);
  await refused({ role: "ADMIN" }, "They are in the team already.");
  // A stall that we closed is still a stall.
  await refused({ sellerProfile: { create: { status: "SUSPENDED" } } }, /have a stall/);
  await assert.rejects(team.remove(adminId, adminId), { status: 409 });

  const helper = await createUser({ role: "SUPPORT" });
  await assert.rejects(new SellerApplicationsService(prisma).create(helper.id, { storeName: "Kiln", storeDescription: "Cups", phone: "+000 555 0100", address: "14 Demo Road" }), { status: 409 });
  assert.equal(await db.sellerApplication.count({ where: { userId: helper.id } }), 0);
});

test("someone who leaves the team is out at once", async () => {
  const { id: adminId } = await admin;
  const helper = await createUser({ role: "SUPPORT" });
  const { accessToken, refreshToken } = await signInWithCode(helper);
  const guard = new RolesGuard({ getAllAndOverride: () => ["ADMIN", "SUPPORT"] }, prisma);
  const user = tokens.verifyAccessToken(accessToken);
  const open = async () => guard.canActivate({ getClass: () => null, getHandler: () => null, switchToHttp: () => ({ getRequest: () => ({ user }) }) });
  assert.equal(await open(), true);

  await team.remove(adminId, helper.id);
  await assert.rejects(open, { status: 401 });
  await assert.rejects(auth.refresh(refreshToken), { status: 401, message: "Invalid refresh token." });
  assert.equal((await signIn(helper)).user.role, "BUYER");
  await assert.rejects(team.remove(adminId, helper.id), { status: 409 });
});

test("support staff see an order without what only administrators need", async () => {
  const buyer = await createUser();
  const { sellerProfile } = await db.user.create({ include: { sellerProfile: { include: { store: { include: { products: true } } } } }, data: {
    email: randomUUID() + "@example.invalid", fullName: "Selam Maker", passwordHash: "fixture", role: "SELLER",
    sellerProfile: { create: { status: "APPROVED", store: { create: { name: "Team Pots", slug: randomUUID(), description: "Fixture", status: "APPROVED",
      products: { create: { title: "Mug", slug: randomUUID(), description: "Fixture", priceCents: 2000, stockQuantity: 1, status: "APPROVED", category: { create: { name: "Team", slug: randomUUID() } } } } } } } } } });
  const { id: storeId, products: [{ id: productId }] } = sellerProfile.store;
  const { id } = await db.order.create({ data: { orderNumber: "TEAM-" + randomUUID(), buyerId: buyer.id, status: "DELIVERED", subtotalCents: 2000, totalCents: 2000, shippingAddress: { line1: "Test Street 1", city: "Addis Ababa", country: "ET" },
    items: { create: { productId, storeId, productTitle: "Mug", unitPriceCents: 2000, quantity: 1, totalCents: 2000, paidCents: 2000, sellerFulfillmentStatus: "DELIVERED" } },
    payment: { create: { providerRef: "cs_team_" + randomUUID(), amountCents: 2000, status: "PAID" } } } });
  const { items: [{ id: orderItemId }] } = await db.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
  await db.orderReturn.create({ data: { orderId: id, storeId, reason: "FAULTY", status: "REFUSED", answeredBy: "SELLER", answeredAt: new Date(), answer: "It left here whole.", helpAskedAt: new Date(), helpNote: "They don’t answer.", items: { create: { orderItemId, quantity: 1, amountCents: 2000 } } } });
  await db.orderReturn.create({ data: { orderId: id, storeId, reason: "FAULTY", status: "ACCEPTED", answeredBy: "SELLER", answeredAt: new Date(), answer: "The potter’s home" } });
  await db.refund.create({ data: { orderId: id, storeId, amountCents: 100, decidedBy: "SELLER", status: "FAILED", reason: "Late" } });

  const [full, seen] = [await orders.getOne(id), await orders.getOneForSupport(id)];
  assert.deepEqual([full.stuckRefundIds.length, full.returns[0].answers.length > 0, /^cs_team_/.test(full.payment.providerRef)], [1, true, true]);
  assert.deepEqual([seen.stuckRefundIds, seen.returns[0].answers, seen.payment.status], [[], [], "PAID"]);
  assert.deepEqual([full.returns[0].sendBackTo, seen.returns[0].sendBackTo], ["The potter’s home", null]);
  assert.equal(JSON.stringify(seen).includes("cs_team_"), false);
  assert.deepEqual([seen.buyer.email, seen.returns[0].helpNote, seen.returns[0].needsUs], [buyer.email, "They don’t answer.", true]);
});
