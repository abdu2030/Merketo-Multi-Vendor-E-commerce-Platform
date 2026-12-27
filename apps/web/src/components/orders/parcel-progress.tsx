import { StatusText } from "@/components/ui/status";
import { formatDateTime, formatDays } from "@/lib/format";
import type { BuyerOrderDetail, OrderStatus } from "@/lib/orders";

const steps: { status: OrderStatus; label: string }[] = [
  { status: "PAID", label: "Paid" },
  { status: "PROCESSING", label: "Being packed" },
  { status: "SHIPPED", label: "On the way" },
  { status: "DELIVERED", label: "Delivered" }
];

/** The steps of one parcel: when each began, and when the stall promised the ones to come. */
export function ParcelProgress({
  item: { courier, deliveredAt, expected, packingAt, sellerFulfillmentStatus, sentAt, trackingNumber },
  keepsPromises,
  paidAt,
  promise
}: {
  /** Anything in the parcel. */
  item: BuyerOrderDetail["items"][number];
  /** Shows what was promised for the steps that are done, too. */
  keepsPromises?: boolean;
  paidAt: string;
  promise?: BuyerOrderDetail["deliveries"][number];
}) {
  const current = steps.findIndex(({ status }) => status === sellerFulfillmentStatus);

  if (current < 0) {
    return (
      <p className="mt-3">
        <StatusText status={sellerFulfillmentStatus} />
      </p>
    );
  }

  const dates = [paidAt, packingAt, sentAt, deliveredAt];
  const days = promise && formatDays(promise.arrivesFrom, promise.arrivesTo);
  const arrives = expected?.isLate ? `Promised for ${days}. It was sent late, so expect it ${formatDays(expected.from, expected.to)}.` : `Expected ${days}`;
  const promises = promise ? [null, null, `To be sent by ${formatDays(promise.sendBy, promise.sendBy)}`, arrives] : [];
  const carrier = trackingNumber ? (courier ? `${courier}, tracking number ${trackingNumber}` : `Tracking number ${trackingNumber}`) : courier;

  return (
    <ol className="mt-4">
      {steps.map(({ label, status }, index) => {
        const isDone = index <= current;
        const isLast = index === steps.length - 1;
        const date = dates[index];

        return (
          <li aria-current={index === current ? "step" : undefined} className={`relative flex gap-3 ${isLast ? "" : "pb-4"}`} key={status}>
            {isLast ? null : <span aria-hidden="true" className={`absolute -bottom-1.5 left-1.5 top-3 w-0.5 ${index < current ? "bg-green" : "bg-line"}`} />}
            <span aria-hidden="true" className={`relative mt-[5px] h-3.5 w-3.5 flex-none rounded-full border-2 ${isDone ? "border-green bg-green" : "border-edge bg-paper"}`} />
            <div className={isDone ? "" : "text-muted"}>
              <p className={index === current ? "font-semibold" : ""}>{label}</p>
              {isDone && date ? <p className="text-sm text-muted">{formatDateTime(date)}</p> : null}
              {isDone && status === "SHIPPED" && carrier ? <p className="break-words text-sm text-muted [overflow-wrap:anywhere]">{carrier}</p> : null}
              {(!isDone || keepsPromises) && promises[index] ? <p className="text-sm">{promises[index]}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
