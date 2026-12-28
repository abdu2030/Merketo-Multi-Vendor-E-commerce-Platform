"use client";

import { useCallback } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { countWaiting, WorkGroups, WorkList } from "@/components/admin/work-list";
import { useAuth } from "@/components/auth/auth-provider";
import Link from "@/components/ui/link";
import { Empty, Figure, Figures, Loading, Notice, PageHead } from "@/components/ui/states";
import { useOnReturn } from "@/components/ui/use-on-return";
import { usePages } from "@/components/ui/use-pages";
import { AdminDashboardStats } from "@/lib/admin-dashboard";
import { getAdminWork, WorkGroup } from "@/lib/admin-work";
import { formatCount, formatDateTime, formatMoney, plural } from "@/lib/format";

type Row = { label: string; value: number };

/** What waits for an administrator, and how the marketplace is doing. With `show`, the list only has that kind. */
export function AdminToday({ show }: { show?: WorkGroup }) {
  const { accessToken } = useAuth();
  const { error: statsError, isLoading: isCounting, refresh, stats } = useAdmin();
  const work = usePages(
    useCallback((page: number) => getAdminWork(accessToken, page, show), [accessToken, show]),
    "We couldn’t load what is waiting. Please try again.",
    show
  );
  const isLoading = isCounting || work.isLoading;
  const error = statsError || work.error;
  const showNewest = () => Promise.all([work.reload(), refresh()]);

  const notice = error ? (
    <Notice className="mt-6">
      {error}{" "}
      <button className="link" onClick={() => void showNewest()} type="button">
        Try again
      </button>
    </Notice>
  ) : null;

  // Administrators leave this page open all day.
  useOnReturn(showNewest);

  if (!stats) {
    return (
      <>
        <PageHead title="Today" />
        {isLoading ? <Loading>Loading the marketplace...</Loading> : notice}
      </>
    );
  }

  const { orders, products, revenue, sellers, users } = stats;
  const waiting = countWaiting(stats);
  const otherCurrencies = revenue.byCurrency.filter(({ currency }) => currency !== revenue.currency);

  return (
    <>
      <PageHead
        actions={
          <button className="btn btn-outline btn-small" disabled={isLoading} onClick={() => void showNewest()} type="button">
            {isLoading ? "Updating..." : "Update"}
          </button>
        }
        title={waiting ? `${plural(waiting, "decision")} waiting` : "Nothing is waiting for you"}
      >
        <p>
          {waiting ? "Whoever has waited longest is at the top. " : ""}Updated {formatDateTime(stats.generatedAt)}.
        </p>
      </PageHead>
      {notice}
      {stats.problems ? (
        <Notice className="mt-6" tone="note">
          {stats.problems === 1 ? "Something" : `${formatCount(stats.problems)} things`} went wrong in the shop.{" "}
          <Link className="link" href="/dashboard/admin/problems">
            See what it was
          </Link>
        </Notice>
      ) : null}

      <WorkGroups show={show} stats={stats} />
      {!work.shown && work.isLoading ? <Loading>Loading what is waiting...</Loading> : null}
      {work.shown?.items.length ? (
        <WorkList isLoading={work.isLoading} things={work.shown.items} />
      ) : work.shown ? (
        <div className="mt-6">
          <Empty title={waiting ? "Nothing like this is waiting" : "You’re all caught up"}>
            {waiting ? "Choose another group above." : "New applications, products, reports and refunds that don’t get through show up here."}
          </Empty>
        </div>
      ) : null}
      {work.shown?.hasMore ? (
        <button className="btn btn-outline btn-small mt-5" disabled={isLoading} onClick={() => void work.showMore()} type="button">
          {work.isLoading ? "Loading..." : "Show more"}
        </button>
      ) : null}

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
