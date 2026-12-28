import { dayFromNow, formatDays } from "@/lib/format";

/** When an order has to leave the stall. */
export function DueDay({ className = "", sendBy }: { className?: string; sendBy: string }) {
  const today = dayFromNow();
  const day = formatDays(sendBy, sendBy, "short");

  if (sendBy < today) {
    return <p className={`${className} text-tomato`}>Late, it was due {day}</p>;
  }

  return <p className={`${className} ${sendBy === today ? "text-tomato" : ""}`}>Due {sendBy === today ? "today" : sendBy === dayFromNow(1) ? "tomorrow" : day}</p>;
}
