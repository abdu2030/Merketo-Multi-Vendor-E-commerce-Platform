import type { ReactNode } from "react";

export function Details({ rows }: { rows: Array<[label: string, value: ReactNode]> }) {
  return (
    <dl className="grid gap-2.5">
      {rows.map(([label, value]) => (
        <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-4" key={label}>
          <dt className="text-muted">{label}</dt>
          <dd className="whitespace-pre-line break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
