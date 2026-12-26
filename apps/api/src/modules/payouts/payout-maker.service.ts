import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { Prisma, SellerStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { addUp, amountOf } from "./balance";
import { lastFriday, readyFrom, waitingSelect } from "./when";

const LOOK_EVERY_MS = 60 * 60_000;

/** Adds up what each stall gets on Friday. An administrator then sends the money. */
@Injectable()
export class PayoutMaker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PayoutMaker.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    // At startup too, because a host that sleeps when nobody visits can sleep through a Friday.
    void this.run();
    this.timer = setInterval(() => void this.run(), LOOK_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Makes the payouts of the last Friday that aren't there yet. Safe to call at any time, and more than once. */
  async makeDue(now = new Date()) {
    const day = lastFriday(now);
    const stalls = await this.prisma.store.findMany({
      where: {
        status: SellerStatus.APPROVED,
        sellerProfile: { status: SellerStatus.APPROVED },
        balanceLines: { some: { payoutId: null } },
        payoutAccounts: { some: {} },
        payouts: { none: { dueOn: new Date(day) } }
      },
      orderBy: { id: "asc" },
      select: { id: true }
    });

    for (const { id } of stalls) {
      try {
        await this.makeFor(id, day);
      } catch (error) {
        // Another server was faster. Any other problem is tried again on the next run, and keeps nobody else waiting.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
          this.logger.error(`The payout of stall ${id} for ${day} could not be made.`);
        }
      }
    }
  }

  private makeFor(storeId: string, day: string) {
    return this.prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({ where: { balanceLines: { some: { storeId, payoutId: null } } }, select: waitingSelect(storeId) });
      const lines = orders
        .filter((order) => {
          const ready = readyFrom(order);

          return "day" in ready && ready.day <= day;
        })
        .flatMap(({ balanceLines }) => balanceLines.filter(({ payoutId }) => !payoutId));
      const amountCents = amountOf(addUp(lines));

      // More went back than was sold, so it comes off the next one.
      if (amountCents <= 0) {
        return;
      }

      const { id } = await tx.payout.create({ data: { storeId, dueOn: new Date(day), amountCents } });
      const { count } = await tx.balanceLine.updateMany({ where: { id: { in: lines.map((line) => line.id) }, payoutId: null }, data: { payoutId: id } });

      if (count !== lines.length) {
        throw new Error("Some of these sales are in another payout already.");
      }
    }, { timeout: 30_000 });
  }

  private async run() {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;

    try {
      await this.makeDue();
    } catch {
      this.logger.error("Payouts could not be made. Trying again on the next run.");
    } finally {
      this.isRunning = false;
    }
  }
}
