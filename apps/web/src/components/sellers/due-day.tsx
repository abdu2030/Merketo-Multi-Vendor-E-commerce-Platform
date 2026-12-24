import { formatDays } from "@/lib/format";
import type { SellerOrderItem } from "@/lib/seller-orders";

/** When an order has to leave the stall. Nothing for orders from before the stall promised a day. */
export function DueDay({ className, item }: { className: string; item: SellerOrderItem }) {
  if (!item.delivery) {
    return null;
  }

  const { sendBy } = item.delivery;
  const today = new Date().toISOString().slice(0, 10);
  const day = formatDays(sendBy, sendBy, "short");

  return (
    <p className={`${className} ${sendBy <= today ? "text-tomato" : ""}`}>
      {sendBy === today ? "Due today" : sendBy < today ? `Late, it was due ${day}` : `Due ${day}`}
    </p>
  );
}
