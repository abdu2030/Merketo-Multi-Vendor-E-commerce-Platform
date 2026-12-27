import { ConflictException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { UpdateFeesDto } from "./dto/update-fees.dto";
import { feesByCategory, upFrom, USUAL_FEE } from "./fee";

type Fees = { basisPoints: number; categories: { basisPoints: number; categoryId: string }[] };

const CHANGED = "Someone else changed the fees or categories while you were working. Load them again, then make your change.";

@Injectable()
export class FeesService {
  constructor(private readonly prisma: PrismaService) {}

  /** The usual fee, and the categories with another one. */
  async get() {
    const rates = await this.prisma.feeRate.findMany({
      orderBy: [{ category: { name: "asc" } }, { id: "asc" }],
      select: { basisPoints: true, category: { select: { id: true, name: true, parent: { select: { name: true } } } } }
    });

    return {
      basisPoints: rates.find(({ category }) => !category)?.basisPoints ?? USUAL_FEE,
      categories: rates.flatMap(({ basisPoints, category }) =>
        category ? [{ categoryId: category.id, name: category.name, inside: category.parent?.name ?? null, basisPoints }] : []
      )
    };
  }

  /** For sellers. They don't read the names of categories that are hidden from the shop, but still what those mean for the ones inside them. */
  async getForSellers() {
    const [rates, all] = await Promise.all([
      this.prisma.feeRate.findMany({ select: { basisPoints: true, categoryId: true } }),
      this.prisma.category.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, isActive: true, name: true, parentId: true } })
    ]);
    const { basisPoints } = toFees(rates);
    const feeOf = feesByCategory(rates, all);
    const parents = new Map(all.map(({ id, parentId }) => [id, parentId]));
    const active = new Map(all.flatMap((category) => (category.isActive ? [[category.id, category] as const] : [])));

    return {
      basisPoints,
      /** Only where the fee isn't the one of the category that sellers see it in. */
      categories: [...active.values()].flatMap(({ id, name }) => {
        const inside = [...upFrom(id, parents)].slice(1).flatMap((above) => active.get(above) ?? [])[0];
        const fee = feeOf(id);

        return fee === (inside ? feeOf(inside.id) : basisPoints) ? [] : [{ categoryId: id, name, inside: inside?.name ?? null, basisPoints: fee }];
      }),
      /** Every category where it isn't the usual fee. */
      byCategory: Object.fromEntries(all.map(({ id }) => [id, feeOf(id)] as const).filter(([, fee]) => fee !== basisPoints))
    };
  }

  async replace(adminUserId: string, { from, to }: UpdateFeesDto) {
    await this.prisma.$transaction(async (tx) => {
      // This makes a second save wait for the first, so the two lists can't end up mixed. Orders can still read.
      await tx.$executeRaw`LOCK TABLE "fee_rates" IN SHARE ROW EXCLUSIVE MODE`;

      const before = toFees(await tx.feeRate.findMany({ select: { basisPoints: true, categoryId: true } }));
      const known = await tx.category.count({ where: { id: { in: to.categories.map(({ categoryId }) => categoryId) } } });

      if (describe(before) !== describe(from) || known !== to.categories.length) {
        throw new ConflictException(CHANGED);
      }

      await tx.feeRate.deleteMany();
      await tx.feeRate.createMany({
        data: [{ basisPoints: to.basisPoints }, ...to.categories.map(({ basisPoints, categoryId }) => ({ basisPoints, categoryId }))]
      });
      await tx.auditLog.create({
        data: { actorUserId: adminUserId, action: "FEES_UPDATED", entity: "FeeRate", metadata: { from: before, to: plain(to) } }
      });
    });

    return this.get();
  }
}

function toFees(rates: { basisPoints: number; categoryId: string | null }[]): Fees {
  return {
    basisPoints: rates.find(({ categoryId }) => !categoryId)?.basisPoints ?? USUAL_FEE,
    categories: rates.flatMap(({ basisPoints, categoryId }) => (categoryId ? [{ basisPoints, categoryId }] : []))
  };
}

const plain = ({ basisPoints, categories }: Fees): Fees => ({ basisPoints, categories: categories.map(({ basisPoints: own, categoryId }) => ({ basisPoints: own, categoryId })) });

/** The same text for the same fees, in whatever order they are. */
function describe({ basisPoints, categories }: Fees) {
  return [basisPoints, ...categories.map((one) => [one.categoryId, one.basisPoints].join()).sort()].join(";");
}
