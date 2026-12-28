import type { ReactNode } from "react";

const tones = { ink: "bg-ink text-paper", marigold: "bg-marigold text-ink", tomato: "bg-tomato text-paper" };

/** The corner of a photo where labels go, one below the other. The box around the photo has to be `relative`. */
export function PhotoLabels({ children }: { children: ReactNode }) {
  return <span className="absolute left-0 top-3.5 grid justify-items-start gap-1">{children}</span>;
}

/** A few words that help someone decide. */
export function PhotoLabel({ children, tone = "ink" }: { children: ReactNode; tone?: keyof typeof tones }) {
  return <span className={`px-2.5 py-1 text-sm font-semibold ${tones[tone]}`}>{children}</span>;
}
