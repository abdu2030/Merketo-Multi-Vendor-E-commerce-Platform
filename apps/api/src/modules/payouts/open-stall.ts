import { ForbiddenException } from "@nestjs/common";
import { SellerStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

/** The stall of this seller, if it may sell now. */
export async function findOpenStall(prisma: PrismaService, userId: string) {
  const store = await prisma.store.findFirst({
    where: { status: SellerStatus.APPROVED, sellerProfile: { userId, status: SellerStatus.APPROVED } },
    select: { id: true, name: true }
  });

  if (!store) {
    throw new ForbiddenException("Seller store must be approved before getting paid.");
  }

  return store;
}
