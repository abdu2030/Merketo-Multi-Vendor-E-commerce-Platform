import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { DiscountKind, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { isUse } from "./discount";
import { SaveDiscountCodeDto } from "./dto/save-discount-code.dto";

const HIGHEST_PERCENT = 90;
// Nobody needs more, and every code is one that other stalls can't have.
const MOST_CODES = 100;

/** Null stands for the marketplace itself. */
export type CodeOwner = { storeId: string | null };

@Injectable()
export class DiscountCodesService {
  constructor(private readonly prisma: PrismaService) {}

  async findStall(userId: string): Promise<CodeOwner> {
    const store = await this.prisma.store.findFirst({ where: { sellerProfile: { userId } }, select: { id: true } });

    if (!store) {
      throw new NotFoundException("Store was not found for this seller account.");
    }

    return { storeId: store.id };
  }

  async getAll({ storeId }: CodeOwner) {
    const codes = await this.prisma.discountCode.findMany({
      where: { storeId },
      orderBy: { createdAt: "desc" },
      select: { id: true, ...termsSelect, _count: { select: { payments: { where: isUse } } } }
    });

    return codes.map(({ _count, ...code }) => ({ ...code, uses: _count.payments }));
  }

  async create(owner: CodeOwner, dto: SaveDiscountCodeDto, actorUserId: string) {
    const terms = readTerms(dto);

    if ((await this.prisma.discountCode.count({ where: owner })) >= MOST_CODES) {
      throw new ConflictException(`You can have ${MOST_CODES} codes. Delete one you don’t use any more first.`);
    }

    await this.save(async (tx) => {
      const created = await tx.discountCode.create({ data: { ...terms, ...owner }, select: { id: true, ...termsSelect } });

      await keepRecord(tx, { action: "DISCOUNT_CODE_CREATED", actorUserId, entityId: created.id, to: created });
    });

    return this.getAll(owner);
  }

  async update(owner: CodeOwner, id: string, dto: SaveDiscountCodeDto, actorUserId: string) {
    const terms = readTerms(dto);

    await this.save(async (tx) => {
      const before = await findOwned(tx, owner, id);
      const after = await tx.discountCode.update({ where: { id }, data: terms, select: termsSelect });

      await keepRecord(tx, { action: "DISCOUNT_CODE_UPDATED", actorUserId, entityId: id, from: before, to: after });
    });

    return this.getAll(owner);
  }

  /** Orders keep the discount they had. */
  async remove(owner: CodeOwner, id: string, actorUserId: string) {
    await this.prisma.$transaction(async (tx) => {
      const before = await findOwned(tx, owner, id);

      await tx.discountCode.delete({ where: { id } });
      await keepRecord(tx, { action: "DISCOUNT_CODE_DELETED", actorUserId, entityId: id, from: before });
    });

    return this.getAll(owner);
  }

  private async save(work: (tx: Prisma.TransactionClient) => Promise<void>) {
    try {
      await this.prisma.$transaction(work);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("That code is already taken. Try another one.");
      }

      throw error;
    }
  }
}

const termsSelect = {
  code: true,
  kind: true,
  amount: true,
  minSpendCents: true,
  startsAt: true,
  endsAt: true,
  maxUses: true,
  oncePerBuyer: true
} as const satisfies Prisma.DiscountCodeSelect;

type Terms = Prisma.DiscountCodeGetPayload<{ select: typeof termsSelect }>;

/** What to save. Leaving something out means there is no such limit, also when the code had one before. */
function readTerms({ amount, code, endsAt, kind, maxUses, minSpendCents, oncePerBuyer, startsAt }: SaveDiscountCodeDto): Terms {
  if (kind === DiscountKind.PERCENT && (amount < 1 || amount > HIGHEST_PERCENT)) {
    throw new BadRequestException(`Choose a percentage from 1 to ${HIGHEST_PERCENT}.`);
  }

  if (kind === DiscountKind.AMOUNT && amount < 1) {
    throw new BadRequestException("Enter how much the code takes off, such as 5.00.");
  }

  const start = startsAt ?? new Date();

  if (endsAt && endsAt <= start) {
    throw new BadRequestException("The last day can’t be before the first.");
  }

  return {
    code,
    kind,
    amount: kind === DiscountKind.FREE_DELIVERY ? 0 : amount,
    minSpendCents: minSpendCents ?? null,
    startsAt: start,
    endsAt: endsAt ?? null,
    maxUses: maxUses ?? null,
    oncePerBuyer
  };
}

/** Another stall's code looks the same as one that doesn't exist. */
async function findOwned(tx: Prisma.TransactionClient, { storeId }: CodeOwner, id: string) {
  const code = await tx.discountCode.findFirst({ where: { id, storeId }, select: termsSelect });

  if (!code) {
    throw new NotFoundException("Discount code was not found.");
  }

  return code;
}

function keepRecord(
  tx: Prisma.TransactionClient,
  { action, actorUserId, entityId, ...change }: { action: string; actorUserId: string; entityId: string; from?: Terms; to?: Terms }
) {
  // Dates become text here, as they do in every other record.
  const metadata = JSON.parse(JSON.stringify(change)) as Prisma.InputJsonObject;

  return tx.auditLog.create({ data: { action, actorUserId, entity: "DiscountCode", entityId, metadata } });
}
