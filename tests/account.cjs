// What people change about themselves: only their own things, and always exactly one usual address.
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
const home = { label: "Home", line1: "12 Demo Street", city: "Addis Ababa", country: "Ethiopia" };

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

test("an address changes as a whole, and stays the usual one", async () => {
  const me = await createUser();
  const { id } = await users.createAddress(me, { ...home, line2: "Floor 2", phone: "+251 911 000 000" });

  const changed = await users.updateAddress(me, id, { ...home, label: "Work", city: "Adama" });
  assert.deepEqual([changed.id, changed.label, changed.city, changed.line2, changed.phone, changed.isDefault], [id, "Work", "Adama", null, null, true]);
});

test("nobody changes or deletes someone else's address", async () => {
  const [me, other] = [await createUser(), await createUser()];
  const { id } = await users.createAddress(other, home);
  await users.createAddress(me, home);

  for (const attempt of [() => users.updateAddress(me, id, { ...home, city: "Adama" }), () => users.deleteAddress(me, id), () => users.setDefaultAddress(me, id)]) {
    await assert.rejects(attempt, { message: "Address was not found." });
  }

  assert.deepEqual(await list(other), ["Home, Addis Ababa, usual"]);
  assert.deepEqual(await list(me), ["Home, Addis Ababa, usual"]);
});

test("when the usual address is deleted, the newest one takes its place", async () => {
  const me = await createUser();
  const usual = await users.createAddress(me, home);
  await users.createAddress(me, { ...home, label: "Work" });
  const newest = await users.createAddress(me, { ...home, label: "Parents" });

  await users.deleteAddress(me, usual.id);
  assert.deepEqual(await list(me), ["Parents, Addis Ababa, usual", "Work, Addis Ababa"]);

  await users.setDefaultAddress(me, (await users.getAddresses(me))[1].id);
  await users.deleteAddress(me, newest.id);
  assert.deepEqual(await list(me), ["Work, Addis Ababa, usual"]);

  await users.deleteAddress(me, (await users.getAddresses(me))[0].id);
  assert.deepEqual(await list(me), []);
});

test("however many changes arrive at once, exactly one address is the usual one", async () => {
  for (let round = 0; round < 5; round += 1) {
    const me = await createUser();
    await Promise.all(["A1", "B2", "C3", "D4"].map((label) => users.createAddress(me, { ...home, label, isDefault: true })));
    const addresses = await users.getAddresses(me);
    assert.equal(addresses.filter(({ isDefault }) => isDefault).length, 1);

    const [usual, ...others] = addresses;
    await Promise.all([users.deleteAddress(me, usual.id), ...others.map(({ id }) => users.setDefaultAddress(me, id)), users.createAddress(me, home)]);
    const left = await users.getAddresses(me);
    assert.deepEqual([left.length, left.filter(({ isDefault }) => isDefault).length], [4, 1]);
  }
});

test("two first addresses at once don't both become the usual one", async () => {
  for (let round = 0; round < 5; round += 1) {
    const me = await createUser();
    await Promise.all([users.createAddress(me, home), users.createAddress(me, { ...home, label: "Work" })]);
    assert.equal(await db.address.count({ where: { userId: me, isDefault: true } }), 1);
  }
});

async function createUser() {
  const { id } = await db.user.create({
    data: { email: `account-${randomUUID()}@example.invalid`, fullName: "Bethel Buyer", passwordHash: "unused", phone: "+251 900 000 000" }
  });

  return id;
}

async function list(userId) {
  return (await users.getAddresses(userId)).map(({ city, isDefault, label }) => [label, city, ...(isDefault ? ["usual"] : [])].join(", "));
}
