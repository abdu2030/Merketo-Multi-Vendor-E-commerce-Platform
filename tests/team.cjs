// How support staff sign in.
// These tests run the compiled code against a real PostgreSQL database.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { hash } = require("bcryptjs");

const { AuthService } = require("../apps/api/dist/modules/auth/auth.service");
const { EmailActionRateLimitService } = require("../apps/api/dist/modules/auth/email-action-rate-limit.service");
const { JwtTokenService } = require("../apps/api/dist/modules/auth/jwt-token.service");
const { LoginRateLimitService } = require("../apps/api/dist/modules/auth/login-rate-limit.service");
const { PasswordService } = require("../apps/api/dist/modules/auth/password.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { accessSecret, database } = require("./browser/fixture.cjs");

const settings = { DATABASE_URL: database, JWT_ACCESS_SECRET: accessSecret, JWT_REFRESH_SECRET: "team-refresh-" + randomUUID() };
const config = { get: (key) => settings[key] };
const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService(config);
const emails = [];
const emailQueue = { enqueue: async (_id, job) => emails.push(job) };
const tokens = new JwtTokenService(config);
const auth = new AuthService(config, tokens, new PasswordService(), prisma, {}, new LoginRateLimitService(config), emailQueue, new EmailActionRateLimitService());
const password = "Team-" + randomUUID();
const askForCode = { status: 401, message: "We emailed you a code. Enter it to sign in." };
const badCode = { status: 401, message: /^That code is wrong, or too old/ };

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

async function createUser(data = {}) {
  return db.user.create({ data: { email: randomUUID() + "@example.invalid", fullName: "Meron Helper", passwordHash: await hash(password, 4), emailVerifiedAt: new Date(), ...data } });
}

const signIn = ({ email }, otp) => auth.login({ email, password, otp });
const newestCode = ({ email }) => emails.filter(({ kind, to }) => kind === "sign-in-code" && to === email).at(-1).code;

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
