import { Injectable } from "@nestjs/common";
import { PayoutStatus, Prisma, ProductStatus, RefundStatus, ReviewStatus, SellerApplicationStatus } from "@prisma/client";
import { reportedChat } from "../chats/whose-chat";
import { readCheckoutSnapshot } from "../checkout/checkout-purchase";
import { toDay } from "../delivery/delivery";
import { PrismaService } from "../prisma/prisma.service";
import { stuckRefund } from "../refunds/what-is-left";
import { stuckWithoutOrder } from "../refunds/without-order";
import { isMissing, whyLookAtReturn } from "../returns/what-can-come-back";
import { LAST_WORK_PAGE, ListWorkDto, WORK_GROUPS, WorkGroup } from "./dto/list-work.dto";

const THINGS_ON_A_PAGE = 20;

/** `since` is when someone began to wait: a buyer for their money, or a stall for an answer. */
type Waiting = { kind: string; id: string; since: Date };
/** Finds the ones of its kind that wait longest, the oldest first. */
type Find = (prisma: PrismaService, take: number) => Promise<Waiting[]>;

/**
 * Every single thing that waits for an administrator, whatever it is, with whoever has waited longest first.
 * What waits is decided where it belongs, so the menu, this list and the page of each kind always agree.
 */
@Injectable()
export class AdminWorkService {
  constructor(private readonly prisma: PrismaService) {}

  async list({ page = 1, show }: ListWorkDto) {
    const until = page * THINGS_ON_A_PAGE;
    // Any kind can have the ones that wait longest, so each gives as many as could fit. And one more, to know whether there is another page.
    const found = await Promise.all((show ? [show] : WORK_GROUPS).flatMap((group) => groups[group]).map((find) => find(this.prisma, until + 1)));
    const things = found.flat().sort((one, other) => one.since.getTime() - other.since.getTime() || (one.id < other.id ? -1 : 1));

    return { items: things.slice(until - THINGS_ON_A_PAGE, until), hasMore: things.length > until && page < LAST_WORK_PAGE };
  }
}

const nameOf = { select: { name: true } } as const;
const orderOf = { select: { id: true, orderNumber: true, contactName: true, buyer: { select: { fullName: true } }, payment: { select: { currency: true } } } } as const;

const describeOrder = ({ buyer, contactName, id, orderNumber }: Prisma.OrderGetPayload<typeof orderOf>) => ({ orderId: id, orderNumber, person: buyer?.fullName ?? contactName });

const findApplications: Find = async (prisma, take) => {
  const applications = await prisma.sellerApplication.findMany({
    where: { status: SellerApplicationStatus.PENDING },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take,
    select: { id: true, storeName: true, createdAt: true, user: { select: { fullName: true } } }
  });

  return applications.map(({ createdAt, id, storeName, user }) => ({ kind: "APPLICATION", id, since: createdAt, stall: storeName, person: user.fullName }));
};

const findProducts: Find = async (prisma, take) => {
  const products = await prisma.product.findMany({
    where: { status: ProductStatus.PENDING_REVIEW },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take,
    select: { id: true, title: true, updatedAt: true, store: nameOf }
  });

  return products.map(({ id, store, title, updatedAt }) => ({ kind: "PRODUCT", id, since: updatedAt, title, stall: store.name }));
};

/** Since when the buyer waits, for each reason. */
const waitsSince = { ASKED_US: "helpAskedAt", NO_ANSWER: "createdAt", NO_MONEY: "sentAt" } as const;

const findReturns: Find = async (prisma, take) => {
  const reasons = whyLookAtReturn();
  const found = await Promise.all(
    (Object.keys(reasons) as (keyof typeof reasons)[]).map(async (why) => {
      const returns = await prisma.orderReturn.findMany({
        where: reasons[why],
        orderBy: [{ [waitsSince[why]]: "asc" }, { id: "asc" }],
        take,
        select: { id: true, reason: true, createdAt: true, helpAskedAt: true, sentAt: true, order: orderOf, store: nameOf }
      });

      return returns.map(({ id, order, reason, store, ...days }) => ({ kind: "RETURN", id, since: days[waitsSince[why]]!, why, isMissing: isMissing({ reason }), stall: store.name, ...describeOrder(order) }));
    })
  );

  return found.flat();
};

const findReviews: Find = async (prisma, take) => {
  const reports = await prisma.reviewReport.groupBy({
    by: ["reviewId"],
    where: { review: { status: ReviewStatus.APPROVED } },
    orderBy: [{ _min: { createdAt: "asc" } }, { reviewId: "asc" }],
    take,
    _min: { createdAt: true }
  });
  const reviews = await prisma.review.findMany({
    where: { id: { in: reports.map(({ reviewId }) => reviewId) } },
    select: { id: true, product: { select: { title: true, store: nameOf } } }
  });
  const sinceOf = new Map(reports.map(({ _min, reviewId }) => [reviewId, _min.createdAt!]));

  return reviews.map(({ id, product: { store, title } }) => ({ kind: "REVIEW", id, since: sinceOf.get(id)!, title, stall: store.name }));
};

const findChats: Find = async (prisma, take) => {
  const chats = await prisma.chat.findMany({
    where: reportedChat,
    orderBy: [{ reportedAt: "asc" }, { id: "asc" }],
    take,
    select: { id: true, reportedAt: true, buyer: { select: { fullName: true } }, order: { select: { contactName: true } }, store: nameOf }
  });

  return chats.map(({ buyer, id, order, reportedAt, store }) => ({ kind: "CHAT", id, since: reportedAt!, stall: store.name, person: buyer?.fullName ?? order?.contactName ?? null }));
};

const findPayments: Find = async (prisma, take) => {
  const payments = await prisma.payment.findMany({
    where: stuckWithoutOrder(),
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take,
    select: { id: true, amountCents: true, currency: true, refundRef: true, createdAt: true, checkoutSnapshot: true, buyer: { select: { fullName: true } } }
  });

  return payments.map(({ amountCents, buyer, checkoutSnapshot, createdAt, currency, id, refundRef }) => ({
    kind: "PAYMENT",
    id,
    since: createdAt,
    amountCents,
    currency,
    isRefused: refundRef !== null,
    person: buyer?.fullName ?? readCheckoutSnapshot(checkoutSnapshot)?.contact?.fullName ?? null
  }));
};

const findRefunds: Find = async (prisma, take) => {
  const refunds = await prisma.refund.findMany({
    where: stuckRefund,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take,
    select: { id: true, amountCents: true, status: true, createdAt: true, order: orderOf }
  });

  return refunds.map(({ amountCents, createdAt, id, order, status }) => ({
    kind: "REFUND",
    id,
    since: createdAt,
    amountCents,
    currency: order.payment?.currency ?? "USD",
    isRefused: status === RefundStatus.FAILED,
    ...describeOrder(order)
  }));
};

/** The bank sent this money back, so each of them needs a look of its own. */
const findReturnedPayouts: Find = async (prisma, take) => {
  const payouts = await prisma.payout.findMany({
    where: { status: PayoutStatus.FAILED },
    orderBy: [{ dueOn: "asc" }, { id: "asc" }],
    take,
    select: { id: true, amountCents: true, currency: true, dueOn: true, store: nameOf }
  });

  return payouts.map(({ dueOn, store, ...payout }) => ({ kind: "RETURNED_PAYOUT", ...payout, since: dueOn, stall: store.name }));
};

/** Someone sends a whole Friday at once, from the bank. A line for each stall would only hide what else waits. */
const findPayoutDays: Find = async (prisma, take) => {
  const days = await prisma.payout.groupBy({
    by: ["dueOn", "currency"],
    where: { status: PayoutStatus.PENDING },
    orderBy: [{ dueOn: "asc" }, { currency: "asc" }],
    take,
    _count: { _all: true },
    _sum: { amountCents: true }
  });

  return days.map(({ _count, _sum, currency, dueOn }) => ({
    kind: "PAYOUTS",
    id: `${toDay(dueOn)}-${currency}`,
    since: dueOn,
    day: toDay(dueOn),
    stalls: _count._all,
    amountCents: _sum.amountCents ?? 0,
    currency
  }));
};

const groups: Record<WorkGroup, Find[]> = {
  stalls: [findApplications],
  products: [findProducts],
  returns: [findReturns],
  reports: [findReviews, findChats],
  money: [findPayments, findRefunds, findReturnedPayouts, findPayoutDays]
};
