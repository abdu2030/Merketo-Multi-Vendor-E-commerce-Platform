import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";
import { SkipLink } from "@/components/ui/skip-link";

/** A quiet header for pages with one job, such as signing in and paying. */
export function SimpleFrame({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="border-b border-line">
        <div className="page flex h-[58px] items-center justify-between gap-6 lg:h-[72px]">
          <Logo />
          {aside}
        </div>
      </header>
      <main className="flex flex-1 flex-col" id="content" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
