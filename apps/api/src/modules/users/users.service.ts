import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AddressDto } from "./dto/address.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        phone: true,
        emailVerifiedAt: true,
        createdAt: true,
        updatedAt: true
      }
    });

    if (!user) {
      throw new NotFoundException("User profile was not found.");
    }

    return user;
  }

  async updateProfile(userId: string, { fullName, phone }: UpdateProfileDto) {
    await this.prisma.user.update({ where: { id: userId }, data: { fullName, phone: phone ?? null } });

    return this.getProfile(userId);
  }

  getAddresses(userId: string) {
    return this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      select: addressSelect
    });
  }

  createAddress(userId: string, dto: AddressDto) {
    return this.changeAddresses(userId, async (tx) => {
      const isFirst = !(await tx.address.count({ where: { userId } }));
      const address = await tx.address.create({ data: { ...toAddressData(dto), userId, isDefault: isFirst }, select: addressSelect });

      return dto.isDefault ? this.makeUsual(tx, userId, address.id) : address;
    });
  }

  /** Orders keep the address that they were sent to, whatever happens here. */
  updateAddress(userId: string, addressId: string, dto: AddressDto) {
    return this.changeAddresses(userId, async (tx) => {
      const { count } = await tx.address.updateMany({ where: { id: addressId, userId }, data: toAddressData(dto) });

      if (!count) {
        throw addressNotFound();
      }

      return dto.isDefault ? this.makeUsual(tx, userId, addressId) : tx.address.findUniqueOrThrow({ where: { id: addressId }, select: addressSelect });
    });
  }

  /** When the usual address goes, the newest one takes its place. */
  async deleteAddress(userId: string, addressId: string) {
    await this.changeAddresses(userId, async (tx) => {
      const { count } = await tx.address.deleteMany({ where: { id: addressId, userId } });

      if (!count) {
        throw addressNotFound();
      }

      const next = await tx.address.findFirst({ where: { userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }], select: { id: true, isDefault: true } });

      if (next && !next.isDefault) {
        await this.makeUsual(tx, userId, next.id);
      }
    });
  }

  async setDefaultAddress(userId: string, addressId: string) {
    const address = await this.prisma.address.findFirst({
      where: { id: addressId, userId },
      select: { id: true }
    });

    if (!address) {
      throw addressNotFound();
    }

    return this.changeAddresses(userId, (tx) => this.makeUsual(tx, userId, addressId));
  }

  /** One change to someone's addresses at a time, so that exactly one of them is the usual one. */
  private changeAddresses<Result>(userId: string, change: (tx: Prisma.TransactionClient) => Promise<Result>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR NO KEY UPDATE`;

      return change(tx);
    });
  }

  private async makeUsual(tx: Prisma.TransactionClient, userId: string, addressId: string) {
    const [address] = await tx.address.updateManyAndReturn({ where: { id: addressId, userId }, data: { isDefault: true }, select: addressSelect });

    if (!address) {
      throw addressNotFound();
    }

    await tx.address.updateMany({ where: { userId, isDefault: true, id: { not: addressId } }, data: { isDefault: false } });

    return address;
  }
}

const addressNotFound = () => new NotFoundException("Address was not found.");

const addressSelect = {
  id: true,
  label: true,
  line1: true,
  line2: true,
  city: true,
  state: true,
  country: true,
  postalCode: true,
  phone: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true
} as const;

function toAddressData(dto: AddressDto) {
  return {
    label: dto.label,
    line1: dto.line1,
    line2: dto.line2 ?? null,
    city: dto.city,
    state: dto.state ?? null,
    country: dto.country,
    postalCode: dto.postalCode ?? null,
    phone: dto.phone ?? null
  };
}
