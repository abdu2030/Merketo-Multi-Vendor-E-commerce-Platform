import { ReturnReason, ReturnStatus } from "@prisma/client";
import { toDay } from "../delivery/delivery";
import { trackingPage } from "../orders/couriers";
import { leftWithStall, RefundableOrder } from "../refunds/what-is-left";
import { ANSWER_DAYS, canAskForHelp, isStallsFault, mayStillCome, refundedCents, ReturnRecord, sendUntil, whatIsMissing } from "./what-can-come-back";

/** For emails to the stall. The web app has its own words. */
export const whyWords: Record<ReturnReason, string> = {
  FAULTY: "it’s damaged or doesn’t work",
  NOT_AS_SHOWN: "it’s not what the page showed",
  WRONG_THING: "they got the wrong thing",
  DOES_NOT_FIT: "it doesn’t fit",
  CHANGED_MIND: "they changed their mind",
  NOT_ARRIVED: "it hasn’t arrived"
};

/** A return, for everyone who may see its order. */
export function describeReturn(one: ReturnRecord, order: RefundableOrder, buyersCountry: unknown) {
  const { answeredAt, courier, createdAt, items, reason, status, trackingNumber, refunds: _refunds, ...others } = one;
  const left = leftWithStall(order, one.storeId);
  const [missing, refundCents] = [whatIsMissing(one, left), refundedCents(one)];

  return {
    ...others,
    reason,
    status,
    answeredAt,
    courier,
    trackingNumber,
    createdAt,
    trackingPage: status === ReturnStatus.SENT ? trackingPage(courier, trackingNumber, buyersCountry) : null,
    items: items.map(({ amountCents, orderItemId, quantity }) => ({ itemId: orderItemId, quantity, amountCents })),
    /** What the buyer gets back for it, and what they got so far. It's less than they were told when the stall gave some of it back before. */
    amountCents: refundCents + missing.totalCents,
    refundCents,
    /** The part that they still wait for. */
    missing,
    /** The stall is to blame, so it pays to get it back. */
    stallPays: isStallsFault(reason),
    answerBy: status === ReturnStatus.ASKED ? toDay(new Date(createdAt.getTime() + ANSWER_DAYS * 86_400_000)) : null,
    sendBy: status === ReturnStatus.ACCEPTED && answeredAt ? toDay(sendUntil(answeredAt)) : null,
    canAskForHelp: canAskForHelp(one, left),
    /** What the buyer can say has come after all. */
    mayStillCome: mayStillCome(one, left)
  };
}
