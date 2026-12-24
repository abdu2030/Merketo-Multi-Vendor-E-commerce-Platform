import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { deliveryTermsSelect } from "./delivery";
import { UpdateDeliveryDto } from "./dto/update-delivery.dto";

@Injectable()
export class SellerDeliveryService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string) {
    const { deliveryRates, dispatchDays } = await this.findStore(this.prisma, userId);

    return { dispatchDays, rates: deliveryRates };
  }

  async replace(userId: string, { dispatchDays, rates }: UpdateDeliveryDto) {
    if (rates.some(({ maxDays, minDays }) => minDays > maxDays)) {
      throw new BadRequestException("The longest time on the way can’t be shorter than the shortest.");
    }

    await this.prisma.$transaction(async (tx) => {
      const { id } = await this.findStore(tx, userId);
      // This makes a second save wait for the first, so the two lists can't end up mixed.
      const before = await tx.store.update({ where: { id }, data: { dispatchDays }, select: deliveryTermsSelect });

      await tx.deliveryRate.deleteMany({ where: { storeId: id } });
      await tx.deliveryRate.createMany({ data: rates.map((rate) => ({ ...rate, storeId: id })) });
      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: "DELIVERY_PRICES_UPDATED",
          entity: "Store",
          entityId: id,
          metadata: { dispatchDays, from: before.deliveryRates, to: rates.map((rate) => ({ ...rate })) }
        }
      });
    });

    return this.get(userId);
  }

  private async findStore(db: Prisma.TransactionClient, userId: string) {
    const store = await db.store.findFirst({
      where: { sellerProfile: { userId } },
      select: { id: true, ...deliveryTermsSelect }
    });

    if (!store) {
      throw new NotFoundException("Store was not found for this seller account.");
    }

    return store;
  }
}
