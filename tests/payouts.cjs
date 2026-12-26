// What a stall is paid, when, and where the money goes. These tests run the compiled code against a real PostgreSQL database.
const { test, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { ValidationPipe } = require("@nestjs/common");
const { PrismaClient } = require("@prisma/client");

const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { PayoutAccountDto } = require("../apps/api/dist/modules/payouts/dto/payout-account.dto");
const { PayoutAccountsService } = require("../apps/api/dist/modules/payouts/payout-accounts.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const auditLogs = new AuditLogsService(prisma, { log: () => {} });
const emailQueue = { enqueue: async (id, job) => emails.push({ id, ...job }) };
const auth = {
  confirmPassword: async (_userId, password) => {
    if (password !== "right") throw Object.assign(new Error("That isn’t your password."), { status: 403 });
  }
};
const accounts = new PayoutAccountsService(prisma, auth, auditLogs, emailQueue);
const telebirr = { bank: "Telebirr", holder: "Selam Seller", number: "+251 91 234 5678" };
let emails;

beforeEach(() => {
  emails = [];
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a seller says where their money goes, and nobody sees the whole number again", async () => {
  const stall = await createStall();
  assert.deepEqual(await accounts.get(stall.userId), { account: null });

  const { account } = await accounts.change(stall.userId, { ...telebirr, password: "right" });
  assert.deepEqual([account.bank, account.holder, account.ending, Object.keys(account).length], ["Telebirr", "Selam Seller", "5678", 4]);
  assert.deepEqual(await accounts.get(stall.userId), { account });

  const [email] = emails;
  assert.deepEqual([emails.length, email.kind, email.to, email.bank, email.ending], [1, "payout-account", stall.email, "Telebirr", "5678"]);
  const [log] = await db.auditLog.findMany({ where: { entityId: stall.storeId } });
  assert.deepEqual([log.action, log.actorUserId, log.metadata.ending], ["PAYOUT_ACCOUNT_CHANGED", stall.userId, "5678"]);
  assert.doesNotMatch(JSON.stringify([emails, log, account]), /234/);
});

test("without the password nothing changes, and an older account is kept to look back at", async () => {
  const stall = await createStall();
  await accounts.change(stall.userId, { ...telebirr, password: "right" });

  await assert.rejects(accounts.change(stall.userId, { ...telebirr, number: "666666", password: "wrong" }), { status: 403 });
  assert.equal((await accounts.get(stall.userId)).account.ending, "5678");
  assert.equal(emails.length, 1);

  await accounts.change(stall.userId, { bank: "Bank of Abyssinia", holder: "Selam Seller", number: "10 0042-77", password: "right" });
  assert.equal((await accounts.get(stall.userId)).account.ending, "4277");
  assert.equal(await db.payoutAccount.count({ where: { storeId: stall.storeId } }), 2);
});

test("a stall that isn't open has no payouts, and details that can't be right are refused", async () => {
  for (const { userId } of [await createStall({ status: "SUSPENDED" }), await createUser()]) {
    await assert.rejects(accounts.get(userId), { status: 403 });
    await assert.rejects(accounts.change(userId, { ...telebirr, password: "right" }), { status: 403 });
  }

  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const check = (wrong) => pipe.transform({ ...telebirr, password: "right", ...wrong }, { type: "body", metatype: PayoutAccountDto });

  assert.equal((await check({ bank: "  Telebirr ", number: "\u200e1000 1234 5678 " })).number, "1000 1234 5678");
  for (const wrong of [{ bank: "" }, { bank: "see evil.example" }, { holder: "S" }, { number: "1234" }, { number: "12345; DROP" }, { number: 100012345678 }, { number: "1".repeat(35) }, { password: undefined }, { storeId: "another" }]) {
    await assert.rejects(check(wrong), { status: 400 }, JSON.stringify(wrong));
  }
});

async function createUser() {
  const email = `${randomUUID()}@example.invalid`;
  const { id: userId } = await db.user.create({ data: { email, fullName: "Selam Seller", passwordHash: "not-used" } });

  return { email, userId };
}

async function createStall({ status = "APPROVED" } = {}) {
  const user = await createUser();
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId: user.userId, status: "APPROVED" } });
  const { id: storeId } = await db.store.create({ data: { sellerProfileId, name: "Payout Pots", slug: randomUUID(), description: "Fixture stall for tests.", status } });

  return { storeId, ...user };
}
