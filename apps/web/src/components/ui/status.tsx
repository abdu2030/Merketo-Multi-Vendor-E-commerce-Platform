export type Status =
  | "PENDING"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "REFUNDED"
  | "DRAFT"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "ARCHIVED"
  | "SUSPENDED";

const statuses: Record<Status, { dot: string; label: string }> = {
  PENDING: { dot: "bg-marigold", label: "Waiting" },
  PAID: { dot: "bg-marigold", label: "Paid" },
  PROCESSING: { dot: "bg-sky", label: "Being packed" },
  SHIPPED: { dot: "bg-cobalt", label: "On the way" },
  DELIVERED: { dot: "bg-green", label: "Delivered" },
  CANCELLED: { dot: "bg-tomato", label: "Cancelled" },
  REFUNDED: { dot: "bg-edge", label: "Refunded" },
  DRAFT: { dot: "bg-edge", label: "Draft" },
  PENDING_REVIEW: { dot: "bg-marigold", label: "In review" },
  APPROVED: { dot: "bg-green", label: "Approved" },
  REJECTED: { dot: "bg-tomato", label: "Not accepted" },
  ARCHIVED: { dot: "bg-edge", label: "Archived" },
  SUSPENDED: { dot: "bg-tomato", label: "Suspended" }
};

export function statusLabel(status: Status) {
  return statuses[status].label;
}

export function StatusText({ label, status }: { label?: string; status: Status }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap font-semibold">
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${statuses[status].dot}`} />
      {label ?? statuses[status].label}
    </span>
  );
}
