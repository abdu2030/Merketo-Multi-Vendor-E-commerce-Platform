import { BadRequestException, Injectable } from "@nestjs/common";
import { OrderStatus, PaymentStatus, Prisma, SellerStatus } from "@prisma/client";
import { addDays, calendarIn, knownTimeZone, listDays, startOfDay } from "../../common/calendar";
import { isClosed } from "../orders/order-status";
import { addUp, amountOf, Earned, keepableSelect, keptBy } from "../payouts/balance";
import { PrismaService } from "../prisma/prisma.service";
import { toCsv, toDollars } from "./csv";
import { ReportQueryDto } from "./dto/report-query.dto";
import { toParts } from "./parts";

const MOST_DAYS = 366;
const BEST_STALLS = 10;
const MOST_SEARCHES = 20;
const MOST_SOURCES = 10;
const MOST_SEARCHES_IN_A_FILE = 5000;
/** Of orders at a time, so that a busy year doesn't fill the memory. */
const BATCH = 500;

export enum ReportFile {
  DAYS = "days",
  ORDERS = "orders",
  SEARCHES = "searches",
  STALLS = "stalls"
}

const statusWords: Record<OrderStatus, string> = {
  PENDING: "Not paid",
  PAID: "Paid",
  PROCESSING: "Being packed",
  SHIPPED: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded"
};

const orderSelect = {
  ...keepableSelect,
  id: true,
  orderNumber: true,
  placedAt: true,
  status: true,
  subtotalCents: true,
  shippingCents: true,
  discountCents: true,
  discountCode: true,
  discountStoreId: true,
  taxCents: true,
  totalCents: true,
  shippingAddress: true
} as const satisfies Prisma.OrderSelect;

type SoldOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
type Period = { dayOf: (moment: Date) => string; from: string; to: string };
type StallSales = Earned & { orders: number; refundedCents: number };

const sum = (amounts: number[]) => amounts.reduce((total, cents) => total + cents, 0);

/** How the marketplace did in some days. Money that goes back later comes off the day of the order, as on the pages of sellers. */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(query: ReportQueryDto) {
    const period = toPeriod(query);
    const days = listDays(period.from, period.to).length;
    const daysBefore = { ...period, from: addDays(period.from, -days), to: addDays(period.from, -1) };
    const [sales, before, searches, visits, visitsBefore] = await Promise.all([
      this.addUpSales(period),
      this.addUpSales(daysBefore),
      this.findSearches(period, MOST_SEARCHES),
      this.findVisits(period),
      this.countVisits(daysBefore)
    ]);
    const stalls = (await this.nameStalls(sales.stalls)).filter(({ orders }) => orders);

    return {
      from: period.from,
      to: period.to,
      sales: {
        cents: sales.cents,
        orders: sales.orders,
        closedOrders: sales.closedOrders,
        feeCents: sales.feeCents,
        refundedCents: sales.refundedCents,
        ...toParts([...sales.days].map(([day, { cents }]) => ({ day, cents })))
      },
      /** As many days, right before these. */
      before: { days, cents: before.cents, orders: before.orders, visits: visitsBefore },
      stalls: {
        count: stalls.length,
        best: stalls.slice(0, BEST_STALLS).map(({ id, itemsCents, name, orders, slug, status }) => ({ id, name, slug, isOpen: status === SellerStatus.APPROVED, cents: itemsCents, orders }))
      },
      searches,
      visits
    };
  }

  /** The same for a spreadsheet, with everything. It has no names or email addresses of buyers, because files get passed on. */
  async getFile(file: ReportFile, query: ReportQueryDto) {
    const period = toPeriod(query);
    const make = {
      [ReportFile.DAYS]: () => this.writeDays(period),
      [ReportFile.ORDERS]: () => this.writeOrders(period),
      [ReportFile.SEARCHES]: () => this.writeSearches(period),
      [ReportFile.STALLS]: () => this.writeStalls(period)
    };

    return { text: await make[file]() };
  }

  private async writeDays(period: Period) {
    const [{ days }, hours] = await Promise.all([this.addUpSales(period), this.prisma.visit.groupBy({ by: ["hour"], where: inside(period), _sum: { count: true } })]);
    const visits = new Map<string, number>();

    for (const { _sum, hour } of hours) {
      const day = period.dayOf(hour);

      visits.set(day, (visits.get(day) ?? 0) + (_sum.count ?? 0));
    }

    return toCsv(["Day", "Visits", "Orders", "Sales"], [...days].map(([day, { cents, orders }]) => [day, visits.get(day) ?? 0, orders, toDollars(cents)]));
  }

  private async writeOrders(period: Period) {
    const stalls = await this.findStalls();
    const nameOf = (id: string) => stalls.get(id)?.name ?? "";
    const rows: string[][] = [];

    for await (const order of this.readOrders(period)) {
      rows.push([
        order.orderNumber,
        period.dayOf(order.placedAt),
        statusWords[order.status],
        (order.shippingAddress as { country?: string | null } | null)?.country ?? "",
        storesOf(order).map(nameOf).join(" / "),
        toDollars(order.subtotalCents),
        toDollars(order.shippingCents),
        toDollars(order.discountCents),
        order.discountCode ?? "",
        order.discountCents ? (order.discountStoreId ? nameOf(order.discountStoreId) : "Marketplace") : "",
        toDollars(order.taxCents),
        toDollars(order.totalCents),
        toDollars(sum(order.refunds.map(({ amountCents }) => amountCents))),
        toDollars(addUp(storesOf(order).map((storeId) => keptBy(order, storeId))).feeCents)
      ]);
    }

    return toCsv(["Order", "Day", "Status", "Country", "Stalls", "Things", "Delivery", "Discount", "Discount code", "Discount paid by", "Tax", "Paid", "Given back", "Our fee"], rows);
  }

  private async writeStalls(period: Period) {
    const { stalls } = await this.addUpSales(period);

    return toCsv(
      ["Stall", "Address", "Orders", "Sales", "Delivery", "Our fee", "For the stall", "Given back to buyers"],
      (await this.nameStalls(stalls)).map((stall) => [
        stall.name,
        `/stalls/${stall.slug}`,
        stall.orders,
        toDollars(stall.itemsCents),
        toDollars(stall.deliveryCents),
        toDollars(stall.feeCents),
        toDollars(amountOf(stall)),
        toDollars(stall.refundedCents)
      ])
    );
  }

  private async writeSearches(period: Period) {
    const { words } = await this.findSearches(period, MOST_SEARCHES_IN_A_FILE);

    return toCsv(["Looked for", "Times", "Last day"], words.map(({ count, lastDay, text }) => [text, count, lastDay]));
  }

  /** Everything that was paid for in these days, the oldest first. */
  private async *readOrders({ dayOf, from, to }: Period) {
    let last: { id: string; placedAt: Date } | undefined;

    while (true) {
      const orders: SoldOrder[] = await this.prisma.order.findMany({
        where: {
          placedAt: { gte: last?.placedAt ?? startOfDay(from, dayOf), lt: startOfDay(addDays(to, 1), dayOf) },
          // Nobody can buy in another currency.
          payment: { currency: "USD", status: { in: [PaymentStatus.PAID, PaymentStatus.REFUNDED] } }
        },
        orderBy: [{ placedAt: "asc" }, { id: "asc" }],
        ...(last ? { cursor: { id: last.id }, skip: 1 } : {}),
        take: BATCH,
        select: orderSelect
      });

      yield* orders;

      if (orders.length < BATCH) {
        return;
      }

      last = orders[BATCH - 1];
    }
  }

  private async addUpSales(period: Period) {
    const days = new Map(listDays(period.from, period.to).map((day) => [day, { cents: 0, orders: 0 }]));
    const stalls = new Map<string, StallSales>();
    const total = { cents: 0, closedOrders: 0, feeCents: 0, orders: 0, refundedCents: 0 };

    for await (const order of this.readOrders(period)) {
      const day = days.get(period.dayOf(order.placedAt))!;
      const isStillSold = order.items.some((item) => !isClosed(item.sellerFulfillmentStatus));

      for (const storeId of storesOf(order)) {
        const kept = keptBy(order, storeId);
        const before = stalls.get(storeId) ?? { ...addUp([]), orders: 0, refundedCents: 0 };
        const refundedCents = sum(order.refunds.filter((refund) => refund.storeId === storeId).map(({ amountCents }) => amountCents));
        const isStillSoldHere = order.items.some((item) => item.storeId === storeId && !isClosed(item.sellerFulfillmentStatus));

        stalls.set(storeId, { ...addUp([before, kept]), orders: before.orders + Number(isStillSoldHere), refundedCents: before.refundedCents + refundedCents });
        day.cents += kept.itemsCents;
        total.cents += kept.itemsCents;
        total.feeCents += kept.feeCents;
        total.refundedCents += refundedCents;
      }

      day.orders += Number(isStillSold);
      total.orders += Number(isStillSold);
      total.closedOrders += Number(!isStillSold);
    }

    return { ...total, days, stalls };
  }

  /** The stall that sold most comes first. */
  private async nameStalls(sales: Map<string, StallSales>) {
    const stalls = await this.findStalls([...sales.keys()]);

    return [...stalls.values()]
      .map((stall) => ({ ...stall, ...sales.get(stall.id)! }))
      .sort((a, b) => b.itemsCents - a.itemsCents || a.name.localeCompare(b.name, "en"));
  }

  private async findStalls(ids?: string[]) {
    const stalls = await this.prisma.store.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, slug: true, status: true } });

    return new Map(stalls.map((stall) => [stall.id, stall]));
  }

  private async countVisits(period: Period) {
    const { _sum } = await this.prisma.visit.aggregate({ where: inside(period), _sum: { count: true } });

    return _sum.count ?? 0;
  }

  /** The site that sent most people comes first. */
  private async findVisits(period: Period) {
    const [count, sources] = await Promise.all([
      this.countVisits(period),
      this.prisma.visit.groupBy({ by: ["source"], where: inside(period), _sum: { count: true }, orderBy: [{ _sum: { count: "desc" } }, { source: "asc" }], take: MOST_SOURCES })
    ]);

    return { count, sources: sources.map(({ _sum, source }) => ({ name: source, count: _sum.count! })) };
  }

  private async findSearches(period: Period, most: number) {
    const where = inside(period);
    const [total, words] = await Promise.all([
      this.prisma.emptySearch.aggregate({ where, _sum: { count: true } }),
      this.prisma.emptySearch.groupBy({ by: ["words"], where, _sum: { count: true }, _max: { hour: true }, orderBy: [{ _sum: { count: "desc" } }, { words: "asc" }], take: most })
    ]);

    return { count: total._sum.count ?? 0, words: words.map((row) => ({ text: row.words, count: row._sum.count!, lastDay: period.dayOf(row._max.hour!) })) };
  }
}

/** The hours of these days, for what we only count. */
const inside = ({ dayOf, from, to }: Period) => ({ hour: { gte: startOfDay(from, dayOf), lt: startOfDay(addDays(to, 1), dayOf) } });

const storesOf = ({ items }: SoldOrder) => [...new Set(items.map(({ storeId }) => storeId))];

function toPeriod({ from, timeZone, to }: ReportQueryDto): Period {
  if (from > to) {
    throw new BadRequestException("The last day can’t be before the first day.");
  }

  if (listDays(from, to).length > MOST_DAYS) {
    throw new BadRequestException("Choose a year at most.");
  }

  return { dayOf: calendarIn(knownTimeZone(timeZone)), from, to };
}
