import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { toDay } from "../delivery/delivery";
import { PrismaService } from "../prisma/prisma.service";
import { findPause, pauseSelect } from "../stalls/stall-pause";
import { PauseStallDto } from "./dto/pause-stall.dto";

const LONGEST_DAYS = 365;
const DAY_MS = 24 * 60 * 60_000;

/** Closes a stall for a while. Orders that are already paid for, or being paid, still have to be sent. */
@Injectable()
export class SellerPauseService {
  constructor(private readonly prisma: PrismaService) {}

  /** Also changes the day of a stall that is closed already. */
  async pause(userId: string, { reopensOn }: PauseStallDto) {
    return this.change(userId, "STALL_PAUSED", { pausedAt: new Date(), reopensOn: reopensOn ? readDay(reopensOn) : null });
  }

  open(userId: string) {
    return this.change(userId, "STALL_OPENED", { pausedAt: null, reopensOn: null });
  }

  private async change(userId: string, action: string, data: { pausedAt: Date | null; reopensOn: Date | null }) {
    const store = await this.prisma.store.findFirst({ where: { sellerProfile: { userId } }, select: { id: true } });

    if (!store) {
      throw new NotFoundException("Store was not found for this seller account.");
    }

    const [saved] = await this.prisma.$transaction([
      this.prisma.store.update({ where: { id: store.id }, data, select: pauseSelect }),
      this.prisma.auditLog.create({
        data: { actorUserId: userId, action, entity: "Store", entityId: store.id, metadata: { reopensOn: data.reopensOn && toDay(data.reopensOn) } }
      })
    ]);

    return { pause: findPause(saved) };
  }
}

function readDay(text: string, now = new Date()) {
  const day = new Date(text);

  // The second check is for days that don't exist, such as 30 February.
  if (Number.isNaN(day.getTime()) || toDay(day) !== text || day <= now || day.getTime() > now.getTime() + LONGEST_DAYS * DAY_MS) {
    throw new BadRequestException("Choose a day from tomorrow on, and at most a year from now.");
  }

  return day;
}
