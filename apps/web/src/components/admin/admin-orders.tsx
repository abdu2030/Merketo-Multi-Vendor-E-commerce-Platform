"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { PageLinks } from "@/components/shop/page-links";
import { Field } from "@/components/ui/field";
import Link from "@/components/ui/link";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { AdminOrderFilters, AdminOrderSummary, getAdminOrders, toQuery } from "@/lib/admin-orders";
import { formatDate, formatMoney, messageFrom, plural } from "@/lib/format";

const PATH = "/dashboard/admin/orders";

const groups: { filters: AdminOrderFilters; label: string }[] = [
  { filters: {}, label: "All" },
  { filters: { refunds: "stuck" }, label: "Refunds to check" },
  { filters: { returns: "waiting" }, label: "Returns to check" },
  { filters: { status: "PAID" }, label: "Paid" },
  { filters: { status: "PROCESSING" }, label: "Being packed" },
  { filters: { status: "SHIPPED" }, label: "On the way" },
  { filters: { status: "DELIVERED" }, label: "Delivered" },
  { filters: { status: "CANCELLED" }, label: "Cancelled" },
  { filters: { status: "REFUNDED" }, label: "Refunded" }
];

/** Every order in the marketplace. What someone looks for is in the address, so going back finds it again. */
export function AdminOrders({ page, refunds, returns, search, status }: AdminOrderFilters) {
  const { accessToken } = useAuth();
  const router = useRouter();
  const [result, setResult] = useState<{ orders: AdminOrderSummary[]; total: number; pages: number } | null>(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    // Someone can choose another group before an answer arrives, so ignore the late one.
    let isCurrent = true;

    async function load(token: string) {
      setIsLoading(true);
      setError("");

      try {
        const next = await getAdminOrders(token, { page, refunds, returns, search, status });
        if (isCurrent) setResult(next);
      } catch (caught) {
        if (isCurrent) {
          setResult(null);
          setError(messageFrom(caught, "We couldn’t load the orders. Please try again."));
        }
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    if (accessToken) {
      void load(accessToken);
    }

    return () => {
      isCurrent = false;
    };
  }, [accessToken, page, refunds, reloads, returns, search, status]);

  function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const words = String(new FormData(event.currentTarget).get("search")).trim();

    router.push(`${PATH}${toQuery({ refunds, returns, search: words, status })}`);
  }

  return (
    <>
      <PageHead title="Orders" />
      <form className="mt-6 flex max-w-xl items-end gap-3" onSubmit={find} role="search">
        <Field className="min-w-0 flex-1" label="Order number, name or email">
          <input className="field h-11" defaultValue={search} key={search} maxLength={100} name="search" type="search" />
        </Field>
        <button className="btn h-11 px-5" type="submit">
          Find
        </button>
      </form>

      <nav aria-label="Groups of orders" className="-mx-4 mt-5 flex gap-7 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        {groups.map(({ filters, label }) => (
          <Link
            aria-current={filters.status === status && filters.refunds === refunds && filters.returns === returns ? "page" : undefined}
            className="flex h-12 flex-none items-center border-b-[3px] border-transparent pt-[3px] font-medium aria-[current=page]:border-green focus-visible:-outline-offset-2"
            href={`${PATH}${toQuery({ ...filters, search })}`}
            key={label}
          >
            {label}
          </Link>
        ))}
      </nav>

      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => setReloads((count) => count + 1)} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {isLoading && !result ? <Loading>Loading the orders...</Loading> : null}

      {result?.orders.length ? (
        <>
          <p className="mt-5 text-sm text-muted" role="status">
            {plural(result.total, "order")}
          </p>
          <ul aria-busy={isLoading} className="mt-3 border-b border-line">
            {result.orders.map(({ buyer, id, itemCount, orderNumber, placedAt, status: orderStatus, totals }) => (
              <li className="border-t border-line" key={id}>
                <Link className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 py-3.5 sm:grid-cols-[minmax(0,1fr)_150px_110px]" href={`${PATH}/${id}`}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium underline-offset-4 group-hover:underline">{orderNumber}</span>
                    <span className="block truncate text-sm text-muted">
                      {[buyer.fullName, buyer.email].filter(Boolean).join(", ")}
                    </span>
                    <span className="block text-sm text-muted">
                      {formatDate(placedAt)}, {plural(itemCount, "item")}
                    </span>
                  </span>
                  <span className="row-start-2 sm:row-start-auto">
                    <StatusText status={orderStatus} />
                  </span>
                  <span className="font-semibold sm:text-right">{formatMoney(totals.totalCents, totals.currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <PageLinks hrefFor={(next) => `${PATH}${toQuery({ page: String(next), refunds, returns, search, status })}`} page={Number(page) || 1} totalPages={result.pages} />
        </>
      ) : result && !isLoading ? (
        <div className="mt-6">
          <Empty title={refunds ? "Every refund got through" : returns ? "No return needs us" : "No orders like that"}>
            {refunds
              ? "One shows up here when a bank refuses it, or when Stripe keeps saying no."
              : returns
                ? "One shows up here when the buyer asks for help, or when a stall keeps them waiting."
                : search ? "Try fewer letters, or another group above." : "Choose another group above."}
          </Empty>
        </div>
      ) : null}
    </>
  );
}
