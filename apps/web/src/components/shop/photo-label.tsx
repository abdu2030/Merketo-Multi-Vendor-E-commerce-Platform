import type { ReactNode } from "react";

/** A few words over the corner of a photo. The box around the photo has to be `relative`. */
export function PhotoLabel({ children, isBright = false }: { children: ReactNode; isBright?: boolean }) {
  return <span className={`absolute left-0 top-3.5 px-2.5 py-1 text-sm font-semibold ${isBright ? "bg-marigold text-ink" : "bg-ink text-paper"}`}>{children}</span>;
}
