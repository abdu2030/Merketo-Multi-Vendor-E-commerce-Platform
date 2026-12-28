import type { Prisma } from "@prisma/client";
import { toDay } from "../delivery/delivery";

export const pauseSelect = { pausedAt: true, reopensOn: true } as const satisfies Prisma.StoreSelect;

type PauseColumns = Prisma.StoreGetPayload<{ select: typeof pauseSelect }>;

/**
 * Whether the seller has closed the stall for a while. It opens by itself when its day starts, in UTC like the days
 * that we promise buyers. Without a day, it stays closed until the seller opens it.
 */
export function findPause({ pausedAt, reopensOn }: PauseColumns, now = new Date()) {
  return pausedAt && (!reopensOn || reopensOn > now) ? { reopensOn: reopensOn && toDay(reopensOn) } : null;
}

/** The same rule, for the database. */
export function pausedWhere(now = new Date()) {
  return { pausedAt: { not: null }, OR: [{ reopensOn: null }, { reopensOn: { gt: now } }] } satisfies Prisma.StoreWhereInput;
}

export function withPause<Stall extends PauseColumns>({ pausedAt, reopensOn, ...stall }: Stall) {
  return { ...stall, pause: findPause({ pausedAt, reopensOn }) };
}
