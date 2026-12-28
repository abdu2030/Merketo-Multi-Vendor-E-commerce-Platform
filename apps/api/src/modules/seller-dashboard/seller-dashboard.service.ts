import { Injectable, NotFoundException } from "@nestjs/common";
import { ReturnStatus } from "@prisma/client";
import { countUnread } from "../chats/whose-chat";
import { PrismaService } from "../prisma/prisma.service";
import { withPause } from "../stalls/stall-pause";
import { findSetup } from "../stalls/stall-setup";
import { UpdateStoreSettingsDto } from "./dto/update-store-settings.dto";
import { unsentAt } from "./seller-today.service";

@Injectable()
export class SellerDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard(userId: string) {
    const sellerProfile = await this.findSellerProfile(userId);
    const store = sellerProfile.store;
    const [productCount, orderItemCount, ordersToSend, returnsToAnswer, unreadMessages] = store
      ? await Promise.all([
          this.prisma.product.count({ where: { storeId: store.id } }),
          this.prisma.orderItem.count({ where: { storeId: store.id } }),
          this.prisma.order.count({ where: { items: { some: unsentAt(store.id) } } }),
          // The buyer waits for an answer, or for the money.
          this.prisma.orderReturn.count({ where: { storeId: store.id, status: { in: [ReturnStatus.ASKED, ReturnStatus.SENT] } } }),
          countUnread(this.prisma, { side: "STALL", userId }),
        ])
      : [0, 0, 0, 0, 0];

    return {
      sellerProfile: {
        id: sellerProfile.id,
        status: sellerProfile.status,
        bio: sellerProfile.bio,
        phone: sellerProfile.phone,
      },
      store,
      /** What the stall has of everything it needs. Null once it is open. */
      setup: store && !store.openedAt ? await findSetup(this.prisma, store.id) : null,
      metrics: {
        products: productCount,
        orderItems: orderItemCount,
      },
      /** What the seller has to do something about. */
      waiting: { messages: unreadMessages, orders: ordersToSend, returns: returnsToAnswer },
    };
  }

  async getStoreSettings(userId: string) {
    const sellerProfile = await this.findSellerProfile(userId);

    if (!sellerProfile.store) {
      throw new NotFoundException(
        "Store was not found for this seller account.",
      );
    }

    return {
      sellerProfile: {
        id: sellerProfile.id,
        status: sellerProfile.status,
        bio: sellerProfile.bio,
        phone: sellerProfile.phone,
      },
      store: sellerProfile.store,
    };
  }

  async updateStoreSettings(userId: string, dto: UpdateStoreSettingsDto) {
    const sellerProfile = await this.findSellerProfile(userId);

    if (!sellerProfile.store) {
      throw new NotFoundException(
        "Store was not found for this seller account.",
      );
    }

    const store = sellerProfile.store;
    const sellerProfileUpdates = {
      bio: trimOrClear(dto.bio),
      phone: trimOrClear(dto.phone),
    };
    const storeUpdates = {
      name: dto.name?.trim(),
      description: dto.description?.trim(),
      deliveryNote: trimOrClear(dto.deliveryNote),
      returnsNote: trimOrClear(dto.returnsNote),
      awningColor: dto.awningColor,
    };
    const sellerProfileChanges = buildChanges(
      {
        bio: sellerProfile.bio,
        phone: sellerProfile.phone,
      },
      sellerProfileUpdates,
    );
    const storeChanges = buildChanges(
      {
        name: store.name,
        description: store.description,
        deliveryNote: store.deliveryNote,
        returnsNote: store.returnsNote,
        awningColor: store.awningColor,
      },
      storeUpdates,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.sellerProfile.update({
        where: { id: sellerProfile.id },
        data: sellerProfileUpdates,
      });
      await tx.store.update({
        where: { id: store.id },
        data: storeUpdates,
      });

      if (Object.keys(sellerProfileChanges).length > 0) {
        await tx.auditLog.create({
          data: {
            actorUserId: userId,
            action: "SELLER_PROFILE_UPDATED",
            entity: "SellerProfile",
            entityId: sellerProfile.id,
            metadata: {
              changes: sellerProfileChanges,
            },
          },
        });
      }

      if (Object.keys(storeChanges).length > 0) {
        await tx.auditLog.create({
          data: {
            actorUserId: userId,
            action: "STORE_PROFILE_UPDATED",
            entity: "Store",
            entityId: store.id,
            metadata: {
              sellerProfileId: sellerProfile.id,
              changes: storeChanges,
            },
          },
        });
      }
    });

    return this.getStoreSettings(userId);
  }


  private async findSellerProfile(userId: string) {
    const sellerProfile = await this.prisma.sellerProfile.findUnique({
      where: { userId },
      include: { store: true },
    });

    if (!sellerProfile) {
      throw new NotFoundException("Seller profile was not found.");
    }

    return { ...sellerProfile, store: sellerProfile.store && withPause(sellerProfile.store) };
  }
}

/** Leaves out what wasn't sent, and empties what was sent as null or as nothing but spaces. */
function trimOrClear(value: string | null | undefined) {
  return value === undefined ? undefined : value?.trim() || null;
}

type AuditFieldValue = string | null | undefined;
type AuditRecord = Record<string, AuditFieldValue>;
type AuditChangeSet = Record<
  string,
  { from: string | null; to: string | null }
>;

function buildChanges(before: AuditRecord, after: AuditRecord) {
  const changes: AuditChangeSet = {};

  for (const [field, value] of Object.entries(after)) {
    if (typeof value === "undefined") {
      continue;
    }

    const previous = before[field] ?? null;
    const next = value ?? null;

    if (previous !== next) {
      changes[field] = { from: previous, to: next };
    }
  }

  return changes;
}
