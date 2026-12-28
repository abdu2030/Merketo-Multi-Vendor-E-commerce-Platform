import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { StatusText } from "@/components/ui/status";
import { formatDate, formatMoney, plural } from "@/lib/format";
import type { BuyerOrderSummary } from "@/lib/orders";

const MOST_PHOTOS = 3;

export function OrderRow({ order }: { order: BuyerOrderSummary }) {
  const { itemCount, orderNumber, placedAt, previewItems, status, totals } = order;
  const stalls = [...new Set(previewItems.map((item) => item.store.name))].join(", ");

  return (
    <li className="border-t border-line">
      <Link
        className="group grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:gap-x-6"
        href={`/dashboard/orders/${order.id}`}
      >
        <span className="flex gap-1.5">
          {previewItems.slice(0, MOST_PHOTOS).map((item, index) => (
            <Photo alt="" className={`h-[60px] w-[60px] ${index ? "hidden md:block" : ""}`} key={item.id} src={item.productImage} />
          ))}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium underline-offset-4 group-hover:underline">
            {previewItems.map((item) => item.productTitle).join(", ") || orderNumber}
          </span>
          <span className="block truncate text-sm text-muted">
            {formatDate(placedAt)}, {plural(itemCount, "item")}
            {stalls ? ` from ${stalls}${itemCount > previewItems.length ? " and more" : ""}` : ""}
          </span>
          <span className="block truncate text-sm text-muted">Order {orderNumber}</span>
        </span>
        <span className="col-start-2 sm:col-start-auto">
          <StatusText status={status} />
        </span>
        <span className="col-start-2 font-semibold sm:col-start-auto sm:w-24 sm:text-right">{formatMoney(totals.totalCents, totals.currency)}</span>
      </Link>
    </li>
  );
}
