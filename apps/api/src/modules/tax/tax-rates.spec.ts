import { ValidationPipe } from "@nestjs/common";
import { Role } from "@prisma/client";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { AdminTaxController } from "./admin-tax.controller";
import { UpdateTaxDto } from "./dto/update-tax.dto";
import { TaxRatesService } from "./tax-rates.service";

const ethiopia = { country: "ET", basisPoints: 1500, onDelivery: true };
const germany = { country: "DE", basisPoints: 1900, onDelivery: false };

function setUp(saved: (typeof germany)[]) {
  const steps: string[] = [];
  const did = (step: string, answer?: unknown) => jest.fn(async () => (steps.push(step), answer));
  const prisma = {
    $executeRaw: did("lock"),
    taxRate: { findMany: did("read", saved), deleteMany: did("delete"), createMany: did("create") },
    auditLog: { create: did("record") },
    $transaction: jest.fn((work: (tx: unknown) => unknown): unknown => work(prisma))
  };

  return { prisma, steps };
}

describe("the tax for each country", () => {
  it("replaces the whole list and keeps a record", async () => {
    const { prisma, steps } = setUp([germany]);

    await new TaxRatesService(prisma as never).replace("cadmin0001", { from: [germany], rates: [ethiopia] });

    expect(steps).toEqual(["lock", "read", "delete", "create", "record", "read"]);
    expect(prisma.taxRate.createMany).toHaveBeenCalledWith({ data: [ethiopia] });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: { actorUserId: "cadmin0001", action: "TAX_RATES_UPDATED", entity: "TaxRate", metadata: { from: [germany], to: [ethiopia] } }
    });
  });

  it("never undoes what someone else saved in the meantime", async () => {
    const { prisma, steps } = setUp([germany, ethiopia]);
    const replace = (from: (typeof germany)[]) => new TaxRatesService(prisma as never).replace("cadmin0001", { from, rates: [] });

    for (const stale of [[], [germany], [germany, { ...ethiopia, basisPoints: 1000 }], [germany, { ...ethiopia, onDelivery: false }]]) {
      await expect(replace(stale)).rejects.toMatchObject({ status: 409 });
    }

    expect(steps).not.toContain("delete");
    await replace([ethiopia, germany]);
    expect(steps).toContain("delete");
  });

  it("only accepts countries we know, once each, with a sensible percentage", async () => {
    const check = (rates: unknown) =>
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }).transform({ from: [], rates }, { type: "body", metatype: UpdateTaxDto });

    await expect(check([ethiopia, germany])).resolves.toEqual({ from: [], rates: [ethiopia, germany] });
    await expect(check([])).resolves.toEqual({ from: [], rates: [] });

    for (const wrong of [
      { country: "europe" },
      { country: "Ethiopia" },
      { basisPoints: 0 },
      { basisPoints: 5001 },
      { basisPoints: 12.5 },
      { basisPoints: "1500" },
      { onDelivery: undefined },
      { onDelivery: "yes" },
      { sellerId: "cstore0001" }
    ]) {
      await expect(check([{ ...ethiopia, ...wrong }])).rejects.toThrow();
    }

    await expect(check([ethiopia, { ...ethiopia, basisPoints: 100 }])).rejects.toThrow();
  });

  it("lets only administrators in", () => {
    expect(Reflect.getMetadata(ROLES_KEY, AdminTaxController)).toEqual([Role.ADMIN]);
  });
});
