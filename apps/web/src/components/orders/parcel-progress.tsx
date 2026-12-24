import { StatusText } from "@/components/ui/status";
import type { OrderStatus } from "@/lib/orders";

const steps: OrderStatus[] = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"];

export function ParcelProgress({
  expected,
  paidAt,
  status,
  trackingNumber
}: {
  /** The days the stall promised, such as "28 to 30 December". */
  expected: string | null;
  paidAt: string;
  status: OrderStatus;
  trackingNumber: string | null;
}) {
  const current = steps.indexOf(status);

  if (current < 0) {
    return (
      <p className="mt-3">
        <StatusText status={status} />
      </p>
    );
  }

  const details = [paidAt, "The stall is getting it ready", trackingNumber ? `Tracking number ${trackingNumber}` : "With the courier", ""];
  const labels = ["Paid", "Being packed", "On the way", "Delivered"];

  return (
    <ol className="mt-4">
      {steps.map((step, index) => {
        const isDone = index <= current;
        const isLast = index === steps.length - 1;

        return (
          <li aria-current={index === current ? "step" : undefined} className={`relative flex gap-3 ${isLast ? "" : "pb-4"}`} key={step}>
            {isLast ? null : <span aria-hidden="true" className={`absolute -bottom-1.5 left-1.5 top-3 w-0.5 ${index < current ? "bg-green" : "bg-line"}`} />}
            <span aria-hidden="true" className={`relative mt-[5px] h-3.5 w-3.5 flex-none rounded-full border-2 ${isDone ? "border-green bg-green" : "border-edge bg-paper"}`} />
            <div className={isDone ? "" : "text-muted"}>
              <p className={index === current ? "font-semibold" : ""}>{labels[index]}</p>
              {isDone && details[index] ? <p className="break-all text-sm text-muted">{details[index]}</p> : null}
              {isLast && !isDone && expected ? <p className="text-sm">Expected {expected}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
