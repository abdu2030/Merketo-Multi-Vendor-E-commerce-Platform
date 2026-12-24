import type { ReactNode } from "react";
import { formatDate, formatMoney } from "@/lib/format";
import type { BuyerOrderDetail } from "@/lib/orders";
import type { Refund } from "@/lib/refunds";

export const HOW_LONG_BANKS_TAKE = "Banks usually take 5 to 10 working days to show it.";

const words = {
  buyer: {
    who: "You cancelled",
    OWED: "We’re still sending it.",
    SENT: HOW_LONG_BANKS_TAKE,
    FAILED: "Your bank didn’t take it, so we have to pay you another way."
  },
  admin: {
    who: "The buyer cancelled",
    OWED: "Not sent yet. We try again every 10 minutes.",
    SENT: "Sent.",
    FAILED: "The bank refused it, so the buyer still waits for this money."
  }
};

/** The money that goes back to the buyer, and why. */
export function RefundList({ order, renderAction, viewer }: { order: BuyerOrderDetail; renderAction?: (refund: Refund) => ReactNode; viewer: "admin" | "buyer" }) {
  if (!order.refunds.length) {
    return null;
  }

  const nameOf = (storeId: string) => order.items.find(({ store }) => store.id === storeId)?.store.name ?? "The stall";

  return (
    <section>
      <h2 className="text-xl">Money back</h2>
      <ul className="mt-2 grid gap-4">
        {order.refunds.map((refund) => {
          const { amountCents, createdAt, decidedBy, id, reason, status, storeId } = refund;

          return (
            <li key={id}>
              <p className="flex items-baseline justify-between gap-6">
                <span className="text-muted">{formatDate(createdAt)}</span>
                <span className="font-semibold">{formatMoney(amountCents, order.totals.currency)}</span>
              </p>
              <p className="break-words [overflow-wrap:anywhere]">
                {decidedBy === "BUYER" ? `${words[viewer].who} at ${nameOf(storeId)}` : `${decidedBy === "SELLER" ? nameOf(storeId) : `Velabro, for ${nameOf(storeId)}`}: ${reason}`}
              </p>
              <p className="text-sm text-muted">{words[viewer][status]}</p>
              {renderAction?.(refund)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
