import type { ReactNode } from "react";
import { Spoken } from "@/components/ui/spoken";

export function PageHead({ actions, children, title }: { actions?: ReactNode; children?: ReactNode; title: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <h1 className="break-words text-4xl lg:text-5xl">{title}</h1>
        {children ? <div className="mt-3 max-w-2xl text-muted">{children}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="py-16 text-muted" role="status">
      <Spoken>{children}</Spoken>
    </p>
  );
}

/** Says there’s nothing here, and what to do next. It’s a whole page’s message when `isPage` is set. */
export function Empty({ action, children, isPage = false, title }: { action?: ReactNode; children?: ReactNode; isPage?: boolean; title: string }) {
  return (
    <div className={isPage ? "py-8" : "border-y border-line py-14"}>
      {isPage ? <h1 className="max-w-3xl text-4xl lg:text-5xl">{title}</h1> : <h2 className="text-2xl">{title}</h2>}
      {children ? <div className="mt-2 max-w-xl text-muted">{children}</div> : null}
      {action ? <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">{action}</div> : null}
    </div>
  );
}

const tones = {
  problem: { border: "border-tomato", role: "alert" },
  good: { border: "border-green", role: "status" },
  /** Something to know, that was already so when the page opened. */
  note: { border: "border-marigold", role: undefined }
};

/** A problem, good news, or something to know. The words carry the meaning, and the colour only backs them up. */
export function Notice({ children, className = "", tone = "problem" }: { children: ReactNode; className?: string; tone?: keyof typeof tones }) {
  const { border, role } = tones[tone];

  return (
    <p className={`border-l-[3px] bg-linen px-4 py-3 ${border} ${className}`} role={role}>
      {role === "status" ? <Spoken key={typeof children === "string" ? children : undefined}>{children}</Spoken> : children}
    </p>
  );
}

export function Figures({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-x-0 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">{children}</dl>;
}

export function Figure({ label, note, value }: { label: string; note?: ReactNode; value: string }) {
  return (
    <div className="min-w-0 sm:border-l sm:border-line sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="figure mt-1.5 text-3xl">{value}</dd>
      {note ? <dd className="mt-1 text-sm text-muted">{note}</dd> : null}
    </div>
  );
}

export function SummaryRow({ className = "", label, value }: { className?: string; label: string; value: ReactNode }) {
  return (
    <div className={`flex items-baseline justify-between gap-6 py-1 ${className}`}>
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
