import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, ProductStatus } from "@prisma/client";
import { describeDays, toDay } from "../delivery/delivery";
import { PrismaService } from "../prisma/prisma.service";
import { lockProducts } from "../products/product-stock";
import { openStallWhere } from "../products/products.service";
import { SetSalePriceDto } from "./dto/set-sale-price.dto";
import { findStart, historySelect } from "./price-history";
import { daysAfter, findOwnSale, OLD_PRICE_DAYS } from "./sale-price";

const MOST_DAYS_AHEAD = 365;

/** A seller's lower prices. They start and end by the clock, so no job has to run for them. */
@Injectable()
export class SalePricesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Everything that is in the shop, or that has a sale, with what the seller needs to know before choosing a price and days. */
  async getAll(userId: string) {
    const now = new Date();
    const products = await this.prisma.product.findMany({
      where: { store: { sellerProfile: { userId } }, OR: [{ status: ProductStatus.APPROVED, store: openStallWhere }, { sales: { some: { endsAt: { gt: now } } } }] },
      orderBy: [{ title: "asc" }, { id: "asc" }],
      select: { ...pricedSelect(now), title: true, currency: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } }
    });

    return products.map((product) => {
      const { currency, id, images, priceCents, title, variants } = product;
      const first = findStart(product, now);

      return {
        id,
        title,
        imageUrl: images[0]?.url ?? null,
        isInShop: isInShop(product),
        currency,
        priceCents,
        highestCents: priceCents + Math.max(0, ...variants.map(({ priceDeltaCents }) => priceDeltaCents)),
        sale: findOwnSale(product, now),
        /** Null when a sale could start right now. */
        wait: first.at > now ? { until: dayFrom(first.at), why: first.why } : null
      };
    });
  }

  /** Starts a sale, or changes the one that goes on or is planned. */
  async set(userId: string, productId: string, dto: SetSalePriceDto) {
    await this.change(userId, productId, async (tx, product, now) => {
      const current = product.sales.find(({ endsAt }) => endsAt > now);
      const isOn = current && current.startsAt <= now;
      const startsAt = isOn ? current.startsAt : readStart(dto.startsOn, now);
      const endsAt = readEnd(dto.endsOn, startsAt, now);

      if (!isInShop(product)) {
        throw new ConflictException("Only something that is in the shop can have a sale price.");
      }

      if (dto.priceCents * 100 > product.priceCents * 99) {
        throw new BadRequestException("The sale price has to be at least 1% lower than the usual price.");
      }

      // Its old price was checked when it started.
      if (!isOn) {
        assertRealOldPrice(product, startsAt, now);
      }

      const data = { priceCents: dto.priceCents, startsAt, endsAt };
      await (current ? tx.productSale.update({ where: { id: current.id }, data }) : tx.productSale.create({ data: { ...data, productId } }));

      return { action: "SALE_PRICE_SET", metadata: { oldPriceCents: product.priceCents, ...data, before: current ?? null } };
    });

    return this.getAll(userId);
  }

  /** Ends a sale now. One that hasn't started is as if it was never there. */
  async end(userId: string, productId: string) {
    await this.change(userId, productId, async (tx, product, now) => {
      const current = product.sales.find(({ endsAt }) => endsAt > now);

      if (!current) {
        throw new ConflictException("This sale has already ended.");
      }

      await (current.startsAt <= now
        ? tx.productSale.update({ where: { id: current.id }, data: { endsAt: now } })
        : tx.productSale.delete({ where: { id: current.id } }));

      return { action: "SALE_PRICE_ENDED", metadata: { before: current } };
    });

    return this.getAll(userId);
  }

  private async change(
    userId: string,
    productId: string,
    work: (tx: Prisma.TransactionClient, product: PricedProduct, now: Date) => Promise<{ action: string; metadata: Prisma.InputJsonObject }>
  ) {
    await this.prisma.$transaction(async (tx) => {
      // The seller may save the product at the same moment, with another price.
      await lockProducts(tx, [productId]);
      const now = new Date();
      const product = await tx.product.findFirst({ where: { id: productId, store: { sellerProfile: { userId } } }, select: pricedSelect(now) });

      // Another stall's product looks the same as one that doesn't exist.
      if (!product) {
        throw new NotFoundException("Product was not found.");
      }

      await tx.auditLog.create({ data: { actorUserId: userId, entity: "Product", entityId: productId, ...(await work(tx, product, now)) } });
    });
  }
}

function pricedSelect(now: Date) {
  return { ...historySelect(now), id: true, status: true, store: { select: { openedAt: true } }, variants: { select: { priceDeltaCents: true } } } as const satisfies Prisma.ProductSelect;
}

type PricedProduct = Prisma.ProductGetPayload<{ select: ReturnType<typeof pricedSelect> }>;

/** Nobody has paid the price of something in a stall that isn't open yet. */
function isInShop({ status, store }: Pick<PricedProduct, "status" | "store">) {
  return status === ProductStatus.APPROVED && store.openedAt !== null;
}

function assertRealOldPrice(product: PricedProduct, startsAt: Date, now: Date) {
  const first = findStart(product, now);

  if (first.at > startsAt) {
    const day = new Date(dayFrom(first.at));

    throw new ConflictException(
      `${first.why} Shoppers see the old price next to the new one, so it has to be what they paid for ${OLD_PRICE_DAYS} days before. The sale can start on ${describeDays(day, day)}.`
    );
  }
}

/** The first day that starts at this moment or later. */
function dayFrom(date: Date) {
  return toDay(new Date(daysAfter(date, 1).getTime() - 1));
}

function readStart(day: string | null | undefined, now: Date) {
  const start = day ? readDay(day, "first") : now;

  if (start > daysAfter(now, MOST_DAYS_AHEAD)) {
    throw new BadRequestException("Choose a first day within a year from now.");
  }

  return start > now ? start : now;
}

function readEnd(day: string, startsAt: Date, now: Date) {
  const lastDay = readDay(day, "last");
  const end = daysAfter(lastDay, 1);

  if (end <= now) {
    throw new BadRequestException("Choose a last day that is still to come.");
  }

  if (end <= startsAt) {
    throw new BadRequestException("The last day can’t be before the first.");
  }

  if (end > daysAfter(new Date(toDay(startsAt)), OLD_PRICE_DAYS)) {
    throw new BadRequestException(`A sale can last ${OLD_PRICE_DAYS} days at most.`);
  }

  return end;
}

/** Days start at midnight UTC, like the days that we promise buyers. */
function readDay(text: string, which: "first" | "last") {
  const day = new Date(text);

  // For days that don't exist, such as 30 February.
  if (Number.isNaN(day.getTime()) || toDay(day) !== text) {
    throw new BadRequestException(`Choose the ${which} day.`);
  }

  return day;
}
