import { ValidationPipe } from "@nestjs/common";
import { UpdateDeliveryDto } from "./dto/update-delivery.dto";
import { SellerDeliveryService } from "./seller-delivery.service";

const ethiopia = { place: "ET", priceCents: 300, freeFromCents: 5000, minDays: 1, maxDays: 3 };
const europe = { place: "europe", priceCents: 2400, freeFromCents: null, minDays: 5, maxDays: 9 };
const store = { id: "cstore0001", dispatchDays: 2, deliveryRates: [europe] };

function setUp(found: typeof store | null = store) {
  const prisma = {
    store: { findFirst: jest.fn().mockResolvedValue(found), update: jest.fn().mockResolvedValue(found) },
    deliveryRate: { deleteMany: jest.fn(), createMany: jest.fn() },
    auditLog: { create: jest.fn() }
  };
  const opening = { change: jest.fn((_storeId: string, work: (tx: unknown) => unknown) => work(prisma)) };

  return { delivery: new SellerDeliveryService(prisma as never, opening as never), opening, prisma };
}

describe("a seller's delivery prices", () => {
  it("replaces the whole list, only for the seller's own stall, and keeps a record", async () => {
    const { delivery, opening, prisma } = setUp();

    await delivery.replace("cuser00001", { dispatchDays: 1, rates: [ethiopia] });

    // A new stall can open with it.
    expect(opening.change).toHaveBeenCalledWith(store.id, expect.any(Function));
    expect(prisma.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { sellerProfile: { userId: "cuser00001" } } }));
    expect(prisma.store.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: store.id }, data: { dispatchDays: 1 } }));
    expect(prisma.deliveryRate.deleteMany).toHaveBeenCalledWith({ where: { storeId: store.id } });
    expect(prisma.deliveryRate.createMany).toHaveBeenCalledWith({ data: [{ ...ethiopia, storeId: store.id }] });
    expect(prisma.auditLog.create.mock.calls[0][0].data).toMatchObject({
      actorUserId: "cuser00001",
      entityId: store.id,
      metadata: { dispatchDays: 1, from: [europe], to: [ethiopia] }
    });
  });

  it("refuses days in the wrong order, and someone without a stall", async () => {
    const { delivery, prisma } = setUp();

    await expect(delivery.replace("cuser00001", { dispatchDays: 1, rates: [{ ...ethiopia, minDays: 4 }] })).rejects.toThrow("can’t be shorter");
    await expect(setUp(null).delivery.replace("cuser00002", { dispatchDays: 1, rates: [] })).rejects.toThrow("Store was not found");
    expect(prisma.deliveryRate.deleteMany).not.toHaveBeenCalled();
  });

  it("only accepts places we know, once each, with sensible prices and days", async () => {
    const check = (rates: unknown, dispatchDays: unknown = 2) =>
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }).transform(
        { dispatchDays, rates },
        { type: "body", metatype: UpdateDeliveryDto }
      );

    await expect(check([ethiopia, europe])).resolves.toMatchObject({ dispatchDays: 2, rates: [ethiopia, europe] });
    await expect(check([])).resolves.toBeTruthy();

    for (const wrong of [
      { place: "Atlantis" },
      { priceCents: -1 },
      { priceCents: 2.5 },
      { priceCents: "300" },
      { freeFromCents: 0 },
      { minDays: -1 },
      { maxDays: 91 },
      { storeId: "cstore0002" }
    ]) {
      await expect(check([{ ...ethiopia, ...wrong }])).rejects.toThrow();
    }

    await expect(check([ethiopia, ethiopia])).rejects.toThrow();
    await expect(check([null])).rejects.toThrow();
    await expect(check("ET")).rejects.toThrow();
    await expect(check([ethiopia], 0)).rejects.toThrow();
    await expect(check([ethiopia], null)).rejects.toThrow();
  });
});
