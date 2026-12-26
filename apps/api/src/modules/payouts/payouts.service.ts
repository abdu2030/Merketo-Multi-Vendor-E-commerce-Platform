import { Injectable, NotFoundException } from "@nestjs/common";
import { PayoutStatus } from "@prisma/client";
import { toDay } from "../delivery/delivery";
import { PrismaService } from "../prisma/prisma.service";
import { addUp, amountOf } from "./balance";
import { FEE_BASIS_POINTS } from "./fee";
import { findOpenStall } from "./open-stall";
import { describeAccount } from "./payout-accounts.service";
import { fridayFrom, nextFriday, readyFrom, WaitsFor, waitingSelect } from "./when";

/** The page says how many more there are. */
const MOST_ROWS = 50;

const payoutSelect = {
  id: true,
  dueOn: true,
  amountCents: true,
  status: true,
  paidAt: true,
  account: { select: { bank: true, holder: true, number: true, createdAt: true } }
} as const;

/** An order that a stall still gets money for. Without a day, it says what has to happen first. */
type WaitingRow = { orderNumber: string; placedAt: Date; amountCents: number; day: string | null; waitsFor: WaitsFor | null };

const sum = (amounts: number[]) => amounts.reduce((total, cents) => total + cents, 0);

@Injectable()
export class PayoutsService {
  constructor(private readonly prisma: PrismaService) {}

  /** What a seller gets next, what comes later and what they got before. */
  async getAll(userId: string, now = new Date()) {
    const { id: storeId } = await findOpenStall(this.prisma, userId);
    const [waiting, payouts] = await Promise.all([
      this.findWaiting(storeId, now),
      this.prisma.payout.findMany({ where: { storeId }, orderBy: { dueOn: "desc" }, select: payoutSelect })
    ]);

    return {
      feeBasisPoints: FEE_BASIS_POINTS,
      ...waiting,
      paidCents: sum(payouts.filter(({ status }) => status === PayoutStatus.PAID).map(({ amountCents }) => amountCents)),
      payouts: payouts.map(describePayout)
    };
  }

  /** For the stall's front page. */
  async getNext(storeId: string, now = new Date()) {
    const [{ next }, accounts] = await Promise.all([this.findWaiting(storeId, now), this.prisma.payoutAccount.count({ where: { storeId } })]);

    return { day: next.day, amountCents: next.amountCents, feeBasisPoints: FEE_BASIS_POINTS, hasAccount: accounts > 0 };
  }

  /** Every sale and refund in one payout. */
  async getOne(userId: string, id: string) {
    const { id: storeId } = await findOpenStall(this.prisma, userId);
    const payout = await this.prisma.payout.findFirst({
      where: { id, storeId },
      select: {
        ...payoutSelect,
        reference: true,
        failureReason: true,
        lines: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, itemsCents: true, deliveryCents: true, feeCents: true, createdAt: true, order: { select: { orderNumber: true } } }
        }
      }
    });

    if (!payout) {
      throw new NotFoundException("Payout was not found.");
    }

    const { failureReason, lines, reference, ...rest } = payout;

    return {
      ...describePayout(rest),
      reference,
      failureReason,
      totals: addUp(lines),
      lines: lines.map(({ order, ...line }) => ({ ...line, orderNumber: order.orderNumber, amountCents: amountOf(line) }))
    };
  }

  /** The orders that a stall still gets money for, split into those of the next Friday and the rest. */
  private async findWaiting(storeId: string, now: Date) {
    const friday = nextFriday(now);
    const orders = await this.prisma.order.findMany({
      where: { balanceLines: { some: { storeId, payoutId: null } } },
      orderBy: [{ placedAt: "asc" }, { id: "asc" }],
      select: { orderNumber: true, ...waitingSelect(storeId) }
    });
    const rows = orders
      .map(({ orderNumber, ...order }): WaitingRow => {
        const ready = readyFrom(order);

        return {
          orderNumber,
          placedAt: order.placedAt,
          amountCents: amountOf(addUp(order.balanceLines.filter(({ payoutId }) => !payoutId))),
          // It could have been in an earlier payout, if there had been one.
          ...("day" in ready ? { day: [fridayFrom(ready.day), friday].sort().at(-1)!, waitsFor: null } : { day: null, waitsFor: ready.waitsFor })
        };
      })
      // Whatever was cancelled in time adds up to nothing.
      .filter(({ amountCents }) => amountCents);

    return {
      next: { day: friday, ...describeWaiting(rows.filter(({ day }) => day === friday)) },
      // The ones without a day come last.
      later: describeWaiting(rows.filter(({ day }) => day !== friday).sort((a, b) => (a.day ?? "9").localeCompare(b.day ?? "9")))
    };
  }
}

function describeWaiting(orders: WaitingRow[]) {
  return { amountCents: sum(orders.map(({ amountCents }) => amountCents)), count: orders.length, orders: orders.slice(0, MOST_ROWS) };
}

function describePayout({ account, dueOn, ...payout }: { account: Parameters<typeof describeAccount>[0] | null; dueOn: Date; id: string; amountCents: number; status: PayoutStatus; paidAt: Date | null }) {
  return { ...payout, day: toDay(dueOn), account: account && describeAccount(account) };
}
