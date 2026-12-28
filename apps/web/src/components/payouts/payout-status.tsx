import { StatusText } from "@/components/ui/status";
import { formatDate } from "@/lib/format";
import type { Payout } from "@/lib/payouts";

export function PayoutStatus({ payout: { paidAt, status } }: { payout: Pick<Payout, "paidAt" | "status"> }) {
  if (status === "FAILED") {
    return <StatusText label="Didn’t get through" status="REJECTED" />;
  }

  return status === "PAID" && paidAt ? <StatusText label={`Sent ${formatDate(paidAt)}`} status="DELIVERED" /> : <StatusText label="We’re sending it" status="PENDING" />;
}
