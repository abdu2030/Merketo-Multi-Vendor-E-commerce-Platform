import { ForbiddenException, Injectable } from "@nestjs/common";
import { OrderStatus, Prisma, SellerStatus } from "@prisma/client";
import { isTimeZone } from "class-validator";
import { toDay } from "../delivery/delivery";
import { keepableSelect } from "../payouts/balance";
import { PayoutsService } from "../payouts/payouts.service";
import { PrismaService } from "../prisma/prisma.service";
import { buildPublicVisibilityWhere } from "../products/products.service";
import { reviewsOf } from "../stalls/stalls.service";
import { soldFor } from "./sold-for";

const DAY_MS = 86_400_000;
const DAYS_OF_SALES = 14;
const LOW_STOCK = 5;
/** Of each list. The page says how many more there are. */
const MOST_ROWS = 50;

/** Things that the stall still has to send. */
export const unsentAt = (storeId: string) =>
  ({ storeId, sellerFulfillmentStatus: { in: [OrderStatus.PAID, OrderStatus.PROCESSING] } }) satisfies Prisma.OrderItemWhereInput;

@Injectable()
export class SellerTodayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payouts: PayoutsService
  ) {}

  /** What a seller has to do first, and how the stall is doing. */
  async getToday(userId: string, theirTimeZone = "", now = new Date()) {
    const storeId = await this.findStore(userId);
    // A new browser can know a time zone that this server has never heard of. That is no reason to show nothing.
    const timeZone = isTimeZone(theirTimeZone) ? theirTimeZone : "UTC";
    const [toSend, sales, nextPayout, rating, runningLow] = await Promise.all([
      this.findToSend(storeId),
      this.addUpSales(storeId, timeZone, now),
      this.payouts.getNext(storeId, now),
      this.prisma.review.aggregate({ where: reviewsOf(storeId), _avg: { rating: true }, _count: { rating: true } }),
      this.findRunningLow(storeId)
    ]);

    return {
      toSend,
      sales,
      nextPayout,
      rating: { average: Number((rating._avg.rating ?? 0).toFixed(2)), reviews: rating._count.rating },
      runningLow
    };
  }

  /** The order that has to leave first is on top. One without a promised day has been waiting since it was paid. */
  private async findToSend(storeId: string) {
    const unsent = unsentAt(storeId);
    const orders = await this.prisma.order.findMany({
      where: { items: { some: unsent } },
      orderBy: [{ placedAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        orderNumber: true,
        placedAt: true,
        shippingAddress: true,
        deliveries: { where: { storeId }, select: { sendBy: true } },
        items: {
          where: unsent,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, productTitle: true, optionLabel: true, productImage: true, quantity: true, sellerFulfillmentStatus: true }
        }
      }
    });
    const rows = orders.map(({ deliveries: [delivery], items, shippingAddress, ...order }) => ({
      ...order,
      sendBy: delivery ? toDay(delivery.sendBy) : null,
      city: (shippingAddress as { city?: string | null } | null)?.city ?? null,
      isBeingPacked: items.every(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus === OrderStatus.PROCESSING),
      items: items.map(({ sellerFulfillmentStatus: _status, ...item }) => item)
    }));
    const dueDay = ({ placedAt, sendBy }: (typeof rows)[number]) => sendBy ?? toDay(placedAt);

    return { count: rows.length, orders: rows.sort((a, b) => dueDay(a).localeCompare(dueDay(b))).slice(0, MOST_ROWS) };
  }

  /** What was sold on each of the last days, and still is. Money that goes back later is taken off the day of the order. */
  private async addUpSales(storeId: string, timeZone: string, now: Date) {
    const dayOf = calendarIn(timeZone);
    const today = Date.parse(dayOf(now));
    const days = new Map(Array.from({ length: DAYS_OF_SALES }, (_, index) => [toDay(new Date(today - (DAYS_OF_SALES - 1 - index) * DAY_MS)), 0]));
    const orders = await this.prisma.order.findMany({
      // A little too much, because the first day began at another moment in every time zone.
      where: { items: { some: { storeId } }, placedAt: { gte: new Date(now.getTime() - (DAYS_OF_SALES + 1) * DAY_MS) } },
      select: { ...keepableSelect, payment: { select: { currency: true } }, placedAt: true }
    });
    let count = 0;

    for (const { placedAt, ...order } of orders) {
      const day = dayOf(placedAt);
      const cents = soldFor(order, storeId);

      if (cents !== null && days.has(day)) {
        days.set(day, days.get(day)! + cents);
        count += 1;
      }
    }

    return {
      cents: [...days.values()].reduce((total, cents) => total + cents, 0),
      currency: orders[0]?.payment?.currency ?? "USD",
      orders: count,
      days: [...days].map(([day, cents]) => ({ day, cents }))
    };
  }

  /** Things on sale with only a few left. With options, it names the ones that are low, because a sold-out size hides behind the others. */
  private async findRunningLow(storeId: string) {
    const onSale = { ...buildPublicVisibilityWhere(), storeId };
    const few = { stockQuantity: { lte: LOW_STOCK } };
    const [onSaleCount, products] = await Promise.all([
      this.prisma.product.count({ where: onSale }),
      this.prisma.product.findMany({
        where: { ...onSale, OR: [few, { optionNames: { isEmpty: false }, variants: { some: few } }] },
        orderBy: [{ title: "asc" }, { id: "asc" }],
        select: {
          id: true,
          title: true,
          stockQuantity: true,
          optionNames: true,
          images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } },
          variants: { where: few, orderBy: [{ stockQuantity: "asc" }, { sortOrder: "asc" }], select: { optionValues: true, stockQuantity: true } }
        }
      })
    ]);
    const rows = products.map(({ id, images: [image], optionNames, stockQuantity, title, variants }) => ({
      id,
      title,
      image: image?.url ?? null,
      stockQuantity,
      /** Only the ones that are low, the lowest first. Empty when there is nothing to choose. */
      options: optionNames.length ? variants.map(({ optionValues, stockQuantity: left }) => ({ name: optionValues.join(", "), stockQuantity: left })) : []
    }));
    const lowest = ({ options, stockQuantity }: (typeof rows)[number]) => options[0]?.stockQuantity ?? stockQuantity;

    return { onSale: onSaleCount, count: rows.length, products: rows.sort((a, b) => lowest(a) - lowest(b)).slice(0, MOST_ROWS) };
  }

  private async findStore(userId: string) {
    const store = await this.prisma.store.findFirst({
      where: { status: SellerStatus.APPROVED, sellerProfile: { userId, status: SellerStatus.APPROVED } },
      select: { id: true }
    });

    if (!store) {
      throw new ForbiddenException("Seller store must be approved before selling.");
    }

    return store.id;
  }
}

/** Tells which day a moment is on in this time zone, such as "2026-12-28". Making a calendar is slow, so use one for many moments. */
function calendarIn(timeZone: string) {
  const calendar = new Intl.DateTimeFormat("en-GB", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" });

  return (moment: Date) => {
    const parts = calendar.formatToParts(moment);

    return ["year", "month", "day"].map((name) => parts.find(({ type }) => type === name)!.value).join("-");
  };
}
