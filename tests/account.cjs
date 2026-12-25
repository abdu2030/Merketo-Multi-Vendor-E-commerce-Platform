// What people change about themselves, and only about themselves.
// These tests run the compiled code against a real PostgreSQL database.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { plainToInstance } = require("class-transformer");
const { validate } = require("class-validator");

const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { UpdateProfileDto } = require("../apps/api/dist/modules/users/dto/update-profile.dto");
const { UsersService } = require("../apps/api/dist/modules/users/users.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const users = new UsersService(prisma);

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("someone changes their name and phone number, and nobody else's", async () => {
  const [me, other] = [await createUser(), await createUser()];

  const changed = await users.updateProfile(me, { fullName: "Hana Tesfaye", phone: "+251 911 000 000" });
  assert.deepEqual([changed.id, changed.fullName, changed.phone], [me, "Hana Tesfaye", "+251 911 000 000"]);
  assert.equal("passwordHash" in changed, false);

  assert.equal((await users.updateProfile(me, { fullName: "Hana Tesfaye" })).phone, null);
  const { fullName, phone } = await db.user.findUnique({ where: { id: other } });
  assert.deepEqual([fullName, phone], ["Bethel Buyer", "+251 900 000 000"]);
});

test("a name can't hold a link, because we print it in emails", async () => {
  const problemsWith = async (typed) => (await validate(plainToInstance(UpdateProfileDto, typed))).flatMap(({ constraints }) => Object.values(constraints));

  assert.deepEqual(await problemsWith({ fullName: "  ሃና ተስፋዬ ", phone: "" }), []);
  assert.deepEqual(await problemsWith({ fullName: "Win a prize at prize.example" }), ["Leave out web and email addresses, and put a space after each full stop."]);
  assert.deepEqual(await problemsWith({ fullName: " H ", phone: "call me" }), [
    "Enter your full name, in 2 to 80 characters.",
    "Enter the whole phone number, with 7 to 15 digits and no letters."
  ]);
});

async function createUser() {
  const { id } = await db.user.create({
    data: { email: `account-${randomUUID()}@example.invalid`, fullName: "Bethel Buyer", passwordHash: "unused", phone: "+251 900 000 000" }
  });

  return id;
}
