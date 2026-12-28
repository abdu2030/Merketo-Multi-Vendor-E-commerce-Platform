import { ValidationPipe } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { SaveProductsDto } from "./dto/save-products.dto";
import { SavedController } from "./saved.controller";
import { SavedService } from "./saved.service";

const me = "cuser00001";

function setUp(known: string[], existing: string[]) {
  const prisma = {
    product: { findMany: jest.fn().mockResolvedValue(existing.map((id) => ({ id }))) },
    savedProduct: {
      createMany: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue(known.map((productId) => ({ productId })))
    }
  };

  return { prisma, saved: new SavedService(prisma as never) };
}

describe("saved products", () => {
  it("are only for people who are signed in, and only about themselves", async () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SavedController)).toEqual([JwtAuthGuard]);

    const { prisma, saved } = setUp(["cproduct01"], ["cproduct02"]);
    const controller = new SavedController(saved);
    await controller.getAll({ id: me } as never);
    await controller.add({ id: me } as never, { productIds: ["cproduct02"] });
    await controller.remove({ id: me } as never, "cproduct01");

    for (const [{ where }] of prisma.savedProduct.findMany.mock.calls) {
      expect(where).toEqual({ userId: me });
    }

    expect(prisma.savedProduct.createMany.mock.calls[0][0].data).toEqual([expect.objectContaining({ userId: me, productId: "cproduct02" })]);
    expect(prisma.savedProduct.deleteMany).toHaveBeenCalledWith({ where: { userId: me, productId: "cproduct01" } });
  });

  it("take over a visitor's list in order, without what is known, repeated or gone", async () => {
    const { prisma, saved } = setUp(["cknown0001"], ["cnewest001", "cknown0001", "coldest001"]);

    await saved.add(me, ["cnewest001", "cknown0001", "cgone00001", "coldest001", "cnewest001"]);

    const added = prisma.savedProduct.createMany.mock.calls[0][0].data as { productId: string; createdAt: Date }[];
    expect(added.map(({ productId }) => productId)).toEqual(["cnewest001", "coldest001"]);
    expect(added[0].createdAt.getTime()).toBeGreaterThan(added[1].createdAt.getTime());
  });

  it("stop at 500, and the answer shows that something didn't fit", async () => {
    const almostFull = Array.from({ length: 499 }, (_, index) => `cproduct${index}x`);
    const { prisma, saved } = setUp(almostFull, ["cnewest001", "coldest001"]);

    await expect(saved.add(me, ["cnewest001", "coldest001"])).resolves.toEqual({ productIds: almostFull });
    expect(prisma.savedProduct.createMany.mock.calls[0][0].data).toEqual([expect.objectContaining({ productId: "cnewest001" })]);
  });

  it("only take real ids, and not too many at once", async () => {
    const check = (productIds: unknown) => new ValidationPipe({ whitelist: true, transform: true }).transform({ productIds }, { type: "body", metatype: SaveProductsDto });

    await expect(check(["cproduct01"])).resolves.toBeTruthy();
    await expect(check([])).rejects.toThrow();
    await expect(check(["../users"])).rejects.toThrow();
    await expect(check(Array(101).fill("cproduct01"))).rejects.toThrow();
  });
});
