import { addWorkingDays, countWorkingDays } from "./delivery";

/** For a stall that never said how long its parcels take. */
const LONGEST_ON_THE_WAY = 14 * 86_400_000;

/** The first and the last day that a parcel should arrive. When it left some working days late, it arrives that much later too. */
export function expectArrival(sentAt: Date, promise?: Record<"sendBy" | "arrivesFrom" | "arrivesTo", Date>) {
  if (!promise) {
    return { from: sentAt, to: new Date(sentAt.getTime() + LONGEST_ON_THE_WAY) };
  }

  const late = countWorkingDays(promise.sendBy, sentAt);

  return { from: addWorkingDays(promise.arrivesFrom, late), to: addWorkingDays(promise.arrivesTo, late) };
}
