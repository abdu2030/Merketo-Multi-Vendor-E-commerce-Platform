import { ValidationPipe } from "@nestjs/common";
import { DiscountKind, Prisma, Role } from "@prisma/client";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { AdminDiscountsController } from "./admin-discounts.controller";
import { DiscountCodesService } from "./discount-codes.service";
import { SaveDiscountCodeDto } from "./dto/save-discount-code.dto";
import { SellerDiscountsController } from "./seller-discounts.controller";

const spring = { code: "SPRING10", kind: DiscountKind.PERCENT, amount: 10, oncePerBuyer: false };
const stall = { storeId: "cstore0001" };

function setUp({ found = spring as object | null, count = 0 } = {}) {
  const prisma = {
    store: { findFirst: jest.fn().mockResolvedValue({ id: stall.storeId }) },
    discountCode: {
      count: jest.fn().mockResolvedValue(count),
      create: jest.fn().mockResolvedValue({ id: "ccode00001", ...spring }),
      delete: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(found),
      findMany: jest.fn().mockResolvedValue([{ id: "ccode00001", ...spring, _count: { payments: 3 } }]),
      update: jest.fn().mockResolvedValue(spring)
    },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn((work: (tx: unknown) => unknown): unknown => work(prisma))
  };

  return { codes: new DiscountCodesService(prisma as never), prisma };
}

describe("making discount codes", () => {
  it("lists a stall's own codes with how often each was used", async () => {
    const { codes, prisma } = setUp();

    await expect(codes.getAll(await codes.findStall("cuser00001"))).resolves.toEqual([{ id: "ccode00001", ...spring, uses: 3 }]);

    expect(prisma.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { sellerProfile: { userId: "cuser00001" } } }));
    expect(prisma.discountCode.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: stall }));
  });

  it("makes a code for the stall, and keeps a record", async () => {
    const { codes, prisma } = setUp();

    await codes.create(stall, spring, "cuser00001");

    expect(prisma.discountCode.create.mock.calls[0][0].data).toMatchObject({ ...spring, ...stall, minSpendCents: null, endsAt: null, maxUses: null });
    expect(prisma.auditLog.create.mock.calls[0][0].data).toMatchObject({ action: "DISCOUNT_CODE_CREATED", actorUserId: "cuser00001", entityId: "ccode00001" });
  });

  it("says when a code is taken, and when there are too many", async () => {
    const { codes, prisma } = setUp();
    prisma.discountCode.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("taken", { clientVersion: "6", code: "P2002" }));

    await expect(codes.create(stall, spring, "cuser00001")).rejects.toThrow("already taken");
    await expect(setUp({ count: 100 }).codes.create(stall, spring, "cuser00001")).rejects.toThrow("100 codes");
  });

  it("never changes or deletes a code of someone else", async () => {
    const { codes, prisma } = setUp({ found: null });

    await expect(codes.update(stall, "ccode00002", spring, "cuser00001")).rejects.toThrow("not found");
    await expect(codes.remove({ storeId: null }, "ccode00002", "cadmin0001")).rejects.toThrow("not found");

    expect(prisma.discountCode.findFirst.mock.calls.map(([{ where }]) => where)).toEqual([
      { id: "ccode00002", ...stall },
      { id: "ccode00002", storeId: null }
    ]);
    expect(prisma.discountCode.update).not.toHaveBeenCalled();
    expect(prisma.discountCode.delete).not.toHaveBeenCalled();
  });

  it("refuses amounts and days that make no sense", async () => {
    const { codes } = setUp();
    const save = (changed: object) => codes.create(stall, { ...spring, ...changed }, "cuser00001");

    await expect(save({ amount: 0 })).rejects.toThrow("from 1 to 90");
    await expect(save({ amount: 91 })).rejects.toThrow("from 1 to 90");
    await expect(save({ kind: DiscountKind.AMOUNT, amount: 0 })).rejects.toThrow("how much");
    await expect(save({ startsAt: new Date("2027-01-02"), endsAt: new Date("2027-01-01") })).rejects.toThrow("last day");
    await expect(save({ kind: DiscountKind.FREE_DELIVERY, amount: 0 })).resolves.toHaveLength(1);
  });

  it("reads codes as people type them, and accepts nothing it doesn't know", async () => {
    const check = (changed: object) =>
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }).transform(
        { ...spring, ...changed },
        { type: "body", metatype: SaveDiscountCodeDto }
      );

    await expect(check({ code: " spring 10 ", endsAt: "2027-01-01T00:00:00.000Z" })).resolves.toMatchObject({ code: "SPRING10", endsAt: new Date("2027-01-01") });
    await expect(check({ minSpendCents: null, maxUses: null, startsAt: null, endsAt: null })).resolves.toBeTruthy();

    for (const wrong of [
      { code: "ABC" }, { code: "SAVE-10" }, { code: "ሰላም1234" }, { code: 1234 }, { code: "A".repeat(21) }, { kind: "EVERYTHING" }, { amount: 2.5 },
      { amount: -1 }, { minSpendCents: 0 }, { maxUses: 0 }, { endsAt: "soon" }, { oncePerBuyer: "yes" }, { storeId: "cstore0002" }
    ]) {
      await expect(check(wrong)).rejects.toThrow();
    }
  });

  it("lets only sellers and administrators in", () => {
    expect(Reflect.getMetadata(ROLES_KEY, SellerDiscountsController)).toEqual([Role.SELLER]);
    expect(Reflect.getMetadata(ROLES_KEY, AdminDiscountsController)).toEqual([Role.ADMIN]);
  });
});
