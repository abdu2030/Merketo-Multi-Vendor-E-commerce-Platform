import type { ReactNode } from "react";

/**
 * A label above its control. Put the control inside, so clicking the label moves to it.
 * A problem takes the hint's place. Point to it from the control with `aria-describedby={problemId}`.
 */
export function Field({
  children,
  className = "",
  hint,
  label,
  problem,
  problemId
}: {
  children: ReactNode;
  className?: string;
  hint?: string;
  label: string;
  problem?: string;
  problemId?: string;
}) {
  return (
    <div className={className}>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">{label}</span>
        {children}
        {hint && !problem ? <span className="mt-1.5 block text-sm text-muted">{hint}</span> : null}
      </label>
      {problem ? (
        <p className="mt-1.5 text-sm text-tomato" id={problemId}>
          {problem}
        </p>
      ) : null}
    </div>
  );
}
