import { ConflictException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { UpdateFeesDto } from "./dto/update-fees.dto";
import { USUAL_FEE } from "./fee";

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
