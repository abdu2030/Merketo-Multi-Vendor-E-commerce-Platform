import { OrderStatus } from "@prisma/client";

export const stepDatesSelect = { packingAt: true, sentAt: true, deliveredAt: true } as const;

export type StepDates = { packingAt: Date | null; sentAt: Date | null; deliveredAt: Date | null };

const steps: string[] = [OrderStatus.PAID, OrderStatus.PROCESSING, OrderStatus.SHIPPED, OrderStatus.DELIVERED];

export function hasLeftStall(status: string) {
  return status === OrderStatus.SHIPPED || status === OrderStatus.DELIVERED;
}

/**
 * What to save when a parcel moves to another step. Going back forgets what came later, and a skipped step has no date.
 * It leaves out every date that stays the same: a date we never knew stays unknown, and two people who save at once keep each other's dates.
 */
export function moveParcel(from: OrderStatus, to: OrderStatus, known: StepDates, now = new Date()) {
  const [before, after] = [steps.indexOf(from), steps.indexOf(to)];
  const dateOf = (step: OrderStatus, date: Date | null) => {
    const place = steps.indexOf(step);

    if (after < place) return null;

    return after === place && before < place && !date ? now : undefined;
  };

  if (after < 0) {
    return {};
  }

  return {
    packingAt: dateOf(OrderStatus.PROCESSING, known.packingAt),
    sentAt: dateOf(OrderStatus.SHIPPED, known.sentAt),
    deliveredAt: dateOf(OrderStatus.DELIVERED, known.deliveredAt),
    ...(hasLeftStall(to) ? {} : { courier: null, trackingNumber: null })
  };
}
