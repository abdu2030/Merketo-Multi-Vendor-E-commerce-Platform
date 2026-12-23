import type { ReactNode } from "react";

/** A label above its control. Put the control inside, so clicking the label moves to it. */
export function Field({ children, className = "", hint, label }: { children: ReactNode; className?: string; hint?: string; label: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-sm text-muted">{hint}</span> : null}
    </label>
  );
}
