import { ConflictException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { TaxRateDto, UpdateTaxDto } from "./dto/update-tax.dto";

const inOrder = { orderBy: { country: "asc" } } as const;

@Injectable()
export class TaxRatesService {
  constructor(private readonly prisma: PrismaService) {}

  async get() {
    return { rates: await this.prisma.taxRate.findMany(inOrder) };
  }

  async replace(adminUserId: string, { from, rates }: UpdateTaxDto) {
    await this.prisma.$transaction(async (tx) => {
      // This makes a second save wait for the first, so the two lists can't end up mixed. Shoppers can still read.
      await tx.$executeRaw`LOCK TABLE "tax_rates" IN SHARE ROW EXCLUSIVE MODE`;

      const before = await tx.taxRate.findMany(inOrder);

      if (describe(before) !== describe(from)) {
        throw new ConflictException("Someone else changed the taxes while you were working. Load them again, then make your change.");
      }

      await tx.taxRate.deleteMany();
      await tx.taxRate.createMany({ data: rates.map(({ basisPoints, country, onDelivery }) => ({ country, basisPoints, onDelivery })) });
      await tx.auditLog.create({
        data: {
          actorUserId: adminUserId,
          action: "TAX_RATES_UPDATED",
          entity: "TaxRate",
          metadata: { from: before, to: rates.map((rate) => ({ ...rate })) }
        }
      });
    });

    return this.get();
  }
}

/** The same text for the same taxes, in whatever order they are. */
function describe(rates: TaxRateDto[]) {
  return rates
    .map(({ basisPoints, country, onDelivery }) => [country, basisPoints, onDelivery].join())
    .sort()
    .join(";");
}
