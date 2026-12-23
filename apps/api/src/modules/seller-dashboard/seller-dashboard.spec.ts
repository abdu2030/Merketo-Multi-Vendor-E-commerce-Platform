import { ValidationPipe } from "@nestjs/common";
import { UpdateStoreSettingsDto } from "./dto/update-store-settings.dto";
import { SellerDashboardService } from "./seller-dashboard.service";

const profile = {
  id: "cprofile01",
  status: "APPROVED",
  bio: "Two potters.",
  phone: "+000 555 0100",
  store: { id: "cstore0001", name: "Fern & Clay", description: "Cups and vases.", deliveryNote: "On Wednesdays.", returnsNote: null }
};

function setUp() {
  const prisma = {
    sellerProfile: { findUnique: jest.fn().mockResolvedValue(profile), update: jest.fn() },
    store: { update: jest.fn() },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn((work: (tx: unknown) => unknown): unknown => work(prisma))
  };

  return { prisma, settings: new SellerDashboardService(prisma as never) };
}

describe("what a seller writes about their stall", () => {
  it("saves new words, takes away what was emptied, and leaves the rest", async () => {
    const { prisma, settings } = setUp();

    await settings.updateStoreSettings("cuser00001", { bio: null, deliveryNote: "  ", returnsNote: " Unused, please. " });

    expect(prisma.sellerProfile.update).toHaveBeenCalledWith({ where: { id: profile.id }, data: { bio: null, phone: undefined } });
    expect(prisma.store.update).toHaveBeenCalledWith({
      where: { id: profile.store.id },
      data: { name: undefined, description: undefined, deliveryNote: null, returnsNote: "Unused, please." }
    });
    expect(prisma.auditLog.create.mock.calls.map(([{ data }]) => data.metadata.changes)).toEqual([
      { bio: { from: "Two potters.", to: null } },
      { deliveryNote: { from: "On Wednesdays.", to: null }, returnsNote: { from: null, to: "Unused, please." } }
    ]);
  });

  it("refuses notes that are too long, and accepts nothing at all", async () => {
    const check = (body: object) => new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }).transform(body, { type: "body", metatype: UpdateStoreSettingsDto });

    await expect(check({ returnsNote: "a".repeat(601) })).rejects.toThrow();
    await expect(check({ bio: null, phone: null, deliveryNote: null, returnsNote: null })).resolves.toBeTruthy();
  });
});
