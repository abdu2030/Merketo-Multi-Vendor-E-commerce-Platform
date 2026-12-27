import Link from "@/components/ui/link";
import { WorkGroup, WorkThing } from "@/lib/admin-work";
import type { AdminDashboardStats } from "@/lib/admin-dashboard";
import { formatCount, formatDay, formatMoney, plural } from "@/lib/format";

const PATH = "/dashboard/admin";
const DAY = 86_400_000;

const groups: { count: (stats: AdminDashboardStats) => number; label: string; show: WorkGroup }[] = [
  { count: ({ pendingApprovals }) => pendingApprovals.sellerApplications, label: "Stall applications", show: "stalls" },
  { count: ({ pendingApprovals }) => pendingApprovals.products, label: "Products", show: "products" },
  { count: ({ waitingReturns }) => waitingReturns, label: "Returns", show: "returns" },
  { count: ({ reportedChats, reportedReviews }) => reportedReviews + reportedChats, label: "Reports", show: "reports" },
  { count: ({ payoutTasks, stuckPayments, stuckRefunds }) => stuckRefunds + stuckPayments + payoutTasks, label: "Money", show: "money" }
];

export const countWaiting = (stats: AdminDashboardStats) => groups.reduce((total, { count }) => total + count(stats), 0);

/** The kinds that have something waiting. What someone chose is in the address, so going back finds it again. */
export function WorkGroups({ show, stats }: { show?: WorkGroup; stats: AdminDashboardStats }) {
  const waiting = groups.filter((group) => group.count(stats) || group.show === show);

  // With one kind there is nothing to choose.
  if (waiting.length < 2 && !show) {
    return null;
  }

  return (
    <nav aria-label="What to show" className="mt-6 flex flex-wrap gap-2">
      <Link aria-current={show ? undefined : "page"} className="chip" href={PATH}>
        Everything
      </Link>
      {waiting.map(({ count, label, show: name }) => (
        <Link aria-current={show === name ? "page" : undefined} className="chip" href={`${PATH}?show=${name}`} key={name}>
          {label} ({formatCount(count(stats))})
        </Link>
      ))}
    </nav>
  );
}

/** One line for each thing, with whoever has waited longest first. */
export function WorkList({ isLoading, things }: { isLoading: boolean; things: WorkThing[] }) {
  return (
    <ul aria-busy={isLoading} className="mt-6 border-b border-line">
      {things.map((thing, index) => {
        const { detail, href, kind, order, title } = describe(thing);

        return (
          <li
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 border-t border-line py-4 md:grid-cols-[130px_minmax(0,1fr)_auto_auto] md:gap-x-8"
            key={`${thing.kind}-${thing.id}`}
          >
            <p className="text-sm text-muted">{kind}</p>
            <div className="col-start-1 min-w-0 md:col-start-auto">
              <h2 className="break-words font-sans text-base font-medium tracking-normal">{title}</h2>
              <p className="break-words text-sm text-muted">
                {detail}
                {order ? (
                  <>
                    {" "}
                    <span className="inline-block max-w-full">Order {order}.</span>
                  </>
                ) : null}
              </p>
            </div>
            <p className="col-start-1 text-sm font-semibold md:col-start-auto">
              <time dateTime={thing.since}>{waiting(thing.since)}</time>
            </p>
            <Link className={`btn btn-small col-start-2 row-span-3 row-start-1 md:col-start-auto md:row-span-1 ${index ? "btn-outline" : ""}`} href={href}>
              Review<span className="sr-only"> {title}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Counted in days on the calendar, because that is how someone counts who waits. */
function waiting(since: string) {
  const midnight = (date: Date) => new Date(date).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(new Date()) - midnight(new Date(since))) / DAY);

  return days > 1 ? `Waiting ${formatCount(days)} days` : `Waiting since ${days === 1 ? "yesterday" : "today"}`;
}

const whyReturn = {
  ASKED_US: "They don’t agree about a return, and the buyer asked you to decide.",
  NO_ANSWER: "The stall hasn’t answered the buyer yet.",
  NO_MONEY: "The buyer sent it back, and doesn’t have their money yet."
};

const whyMissing = {
  ...whyReturn,
  ASKED_US: "Something never arrived, they don’t agree about it, and the buyer asked you to decide.",
  NO_ANSWER: "Something never arrived, and the stall hasn’t answered the buyer yet."
};

/** What it is about, in words, and where someone decides. */
function describe(thing: WorkThing): { detail: string; href: string; kind: string; order?: string; title: string } {
  const amount = "amountCents" in thing ? formatMoney(thing.amountCents, thing.currency) : "";

  switch (thing.kind) {
    case "APPLICATION":
      return { kind: "Stall application", title: thing.stall, detail: `${thing.person} wants to open this stall.`, href: `${PATH}/seller-applications?open=${thing.id}` };
    case "PRODUCT":
      return { kind: "Product", title: thing.title, detail: `From ${thing.stall}. Shoppers can’t see it until you approve it.`, href: `${PATH}/products?open=${thing.id}` };
    case "RETURN":
      return {
        kind: thing.isMissing ? "Missing parcel" : "Return",
        title: `${nameOf(thing.person)} and ${thing.stall}`,
        detail: (thing.isMissing ? whyMissing : whyReturn)[thing.why],
        order: thing.orderNumber,
        href: `${PATH}/orders/${thing.orderId}#returns`
      };
    case "REVIEW":
      return { kind: "Reported review", title: thing.title, detail: `From ${thing.stall}. Everyone can still read this review.`, href: `${PATH}/reviews?only=${thing.id}` };
    case "CHAT":
      return { kind: "Reported messages", title: `${nameOf(thing.person)} and ${thing.stall}`, detail: "One of them reported their conversation.", href: `${PATH}/messages/${thing.id}` };
    case "PAYMENT":
      return {
        kind: "Refund",
        title: `${amount} for ${nameOf(thing.person)}`,
        detail: `They paid, but we couldn’t make their order. ${thing.isRefused ? "Their bank refused the refund." : "Stripe hasn’t taken the refund yet."}`,
        href: `${PATH}/stuck-payments`
      };
    case "REFUND":
      return {
        kind: "Refund",
        title: `${amount} for ${nameOf(thing.person)}`,
        detail: thing.isRefused ? "Their bank refused it." : "Stripe keeps refusing it.",
        order: thing.orderNumber,
        href: `${PATH}/orders/${thing.orderId}`
      };
    case "RETURNED_PAYOUT":
      return { kind: "Payout", title: `${amount} for ${thing.stall}`, detail: "It didn’t get to them. Send it again.", href: `${PATH}/payouts` };
    case "PAYOUTS":
      return { kind: "Payouts", title: `${plural(thing.stalls, "payout")} to send`, detail: `${amount} in all, for Friday ${formatDay(thing.day)}.`, href: `${PATH}/payouts` };
  }
}

const nameOf = (person: string | null) => person ?? "Someone without an account";
