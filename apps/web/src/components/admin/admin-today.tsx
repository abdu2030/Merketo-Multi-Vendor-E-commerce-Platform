"use client";

import Link from "@/components/ui/link";
import { useAdmin } from "@/components/admin/admin-shell";
import { Figure, Figures, Loading, Notice, PageHead } from "@/components/ui/states";
import { AdminDashboardStats } from "@/lib/admin-dashboard";
import { formatCount, formatDateTime, formatMoney, plural } from "@/lib/format";

type Row = { label: string; value: number };

export function AdminToday() {
  const { error, isLoading, refresh, stats } = useAdmin();

  if (!stats) {
    return (
      <>
        <PageHead title="Today" />
        {isLoading ? (
          <Loading>Loading the marketplace...</Loading>
        ) : (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void refresh()} type="button">
              Try again
            </button>
          </Notice>
        )}
      </>
    );
  }

  const { orders, pendingApprovals, products, reportedChats, reportedReviews, revenue, sellers, stuckRefunds, unsentPayouts, users, waitingReturns } = stats;
  const waiting = pendingApprovals.total + stuckRefunds + waitingReturns + reportedReviews + reportedChats + unsentPayouts;
  const otherCurrencies = revenue.byCurrency.filter(({ currency }) => currency !== revenue.currency);

  return (
    <>
      <PageHead
        actions={
          <button className="btn btn-outline btn-small" disabled={isLoading} onClick={() => void refresh()} type="button">
            {isLoading ? "Updating..." : "Update"}
          </button>
        }
        title={waiting ? `${plural(waiting, "decision")} waiting` : "Nothing is waiting for you"}
      >
        <p>Numbers from {formatDateTime(stats.generatedAt)}.</p>
      </PageHead>
      {error ? <Notice className="mt-6">{error}</Notice> : null}

      <ul className="mt-6 border-b border-line">
        <Task
          count={pendingApprovals.sellerApplications}
          href="/dashboard/admin/seller-applications"
          nothing="Every application has an answer."
          title="Stall applications"
          waiting="People waiting to hear if they can open a stall."
        />
        <Task
          count={pendingApprovals.products}
          href="/dashboard/admin/products"
          nothing="Every product has been checked."
          title="Products to review"
          waiting="Shoppers can’t see these until you approve them."
        />
        <Task
          count={stuckRefunds}
          href="/dashboard/admin/orders?refunds=stuck"
          nothing="Every refund got through."
          title="Refunds to check"
          waiting="Buyers who still wait for their money, because their bank or Stripe said no."
        />
        <Task
          count={waitingReturns}
          href="/dashboard/admin/orders?returns=waiting"
          nothing="No return needs you."
          title="Returns to check"
          waiting="The buyer asked for help, or their stall keeps them waiting."
        />
        <Task
          count={reportedReviews}
          href="/dashboard/admin/reviews"
          nothing="No review needs you."
          title="Reviews to check"
          waiting="Someone reported these. Everyone can still read them."
        />
        <Task
          count={reportedChats}
          href="/dashboard/admin/messages"
          nothing="No conversation needs you."
          title="Conversations to check"
          waiting="A buyer or a stall reported these."
        />
        <Task
          count={unsentPayouts}
          href="/dashboard/admin/payouts"
          nothing="No stall is waiting for its money."
          title="Payouts to send"
          waiting="Stalls that wait for their money."
        />
      </ul>

      <div className="my-10">
        <Figures>
          <Figure label="Paid orders" note={plural(revenue.paidPaymentCount, "payment")} value={formatMoney(revenue.totalPaidCents, revenue.currency)} />
          <Figure
            label="Orders"
            note={`${formatCount(orders.paid + orders.processing + orders.shipped)} on their way`}
            value={formatCount(orders.total)}
          />
          <Figure label="Open stalls" note={`${formatCount(sellers.total)} in all`} value={formatCount(sellers.approved)} />
          <Figure label="Products on sale" note={`${formatCount(products.total)} in all`} value={formatCount(products.approved)} />
          <Figure label="People" note={`${formatCount(users.byRole.BUYER)} buyers`} value={formatCount(users.total)} />
        </Figures>
        {otherCurrencies.length ? (
          <p className="mt-4 text-sm text-muted">
            Also paid: {otherCurrencies.map(({ currency, totalCents }) => formatMoney(totalCents, currency)).join(", ")}
          </p>
        ) : null}
      </div>

      <div className="grid gap-x-14 gap-y-10 md:grid-cols-2">
        <Breakdown rows={orderRows(orders)} title="Orders" />
        <Breakdown rows={productRows(products)} title="Products" />
        <Breakdown rows={stallRows(sellers)} title="Stalls" />
        <Breakdown rows={peopleRows(users.byRole)} title="People" />
      </div>
    </>
  );
}

function Task({ count, href, nothing, title, waiting }: { count: number; href: string; nothing: string; title: string; waiting: string }) {
  return (
    <li className="flex items-center justify-between gap-4 border-t border-line py-4">
      <div className="flex min-w-0 items-center gap-3 sm:gap-5">
        <span className="figure min-w-8 flex-none text-4xl sm:min-w-12">{formatCount(count)}</span>
        <div className="min-w-0">
          <h2 className="font-sans text-base font-medium tracking-normal">{title}</h2>
          <p className="text-sm text-muted">{count ? waiting : nothing}</p>
        </div>
      </div>
      {count ? (
        <Link className="btn btn-outline btn-small flex-none" href={href}>
          Review<span className="sr-only"> {title.toLowerCase()}</span>
        </Link>
      ) : null}
    </li>
  );
}

function Breakdown({ rows, title }: { rows: Row[]; title: string }) {
  const most = Math.max(...rows.map(({ value }) => value), 1);

  return (
    <section>
      <h2 className="text-[1.375rem]">{title}</h2>
      <dl className="mt-3">
        {rows.map(({ label, value }) => (
          <div className="grid grid-cols-[110px_minmax(0,1fr)_56px] items-center gap-3 py-1.5" key={label}>
            <dt className="text-sm text-muted">{label}</dt>
            <dd aria-hidden="true" className="h-3">
              <div className="h-full rounded-r bg-green" style={{ width: `${(value / most) * 100}%` }} />
            </dd>
            <dd className="text-right text-sm font-semibold">{formatCount(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function orderRows(orders: AdminDashboardStats["orders"]): Row[] {
  return [
    { label: "Not paid", value: orders.pending },
    { label: "Paid", value: orders.paid },
    { label: "Being packed", value: orders.processing },
    { label: "On the way", value: orders.shipped },
    { label: "Delivered", value: orders.delivered },
    { label: "Cancelled", value: orders.cancelled },
    { label: "Refunded", value: orders.refunded }
  ];
}

function productRows(products: AdminDashboardStats["products"]): Row[] {
  return [
    { label: "On sale", value: products.approved },
    { label: "In review", value: products.pendingReview },
    { label: "Draft", value: products.draft },
    { label: "Not accepted", value: products.rejected },
    { label: "Archived", value: products.archived }
  ];
}

function stallRows(sellers: AdminDashboardStats["sellers"]): Row[] {
  return [
    { label: "Open", value: sellers.approved },
    { label: "In review", value: sellers.pending },
    { label: "Not accepted", value: sellers.rejected },
    { label: "Suspended", value: sellers.suspended }
  ];
}

function peopleRows(roles: AdminDashboardStats["users"]["byRole"]): Row[] {
  return [
    { label: "Buyers", value: roles.BUYER },
    { label: "Applying to sell", value: roles.PENDING_SELLER },
    { label: "Stall owners", value: roles.SELLER },
    { label: "Admins", value: roles.ADMIN },
    { label: "Support", value: roles.SUPPORT }
  ];
}
