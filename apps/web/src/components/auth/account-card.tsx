"use client";

import Link from "next/link";
import { ReactNode, useEffect, useRef } from "react";
import { BrandLogo } from "@/components/brand/brand-logo";

export const accountButtonClass =
  "flex h-12 w-full items-center justify-center rounded-2xl bg-emerald-600 px-5 text-sm font-extrabold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60";

export function AccountCard({ children, title }: { children: ReactNode; title: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const shownTitle = useRef(title);

  // A new title means a new step, so move screen readers and keyboards to it.
  useEffect(() => {
    if (shownTitle.current !== title) {
      shownTitle.current = title;
      heading.current?.focus();
    }
  }, [title]);

  return (
    <main className="grid min-h-screen place-items-center bg-stone-50 px-4 py-10 text-stone-900">
      <div className="w-full max-w-md">
        <Link className="mb-6 inline-flex" href="/">
          <BrandLogo textClassName="text-stone-950" />
        </Link>
        <section className="rounded-2xl border border-stone-200 bg-white p-6 sm:p-8">
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-950 outline-none" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {children}
        </section>
      </div>
    </main>
  );
}

export function AccountText({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-sm leading-relaxed text-stone-600">{children}</p>;
}

export function AccountError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
      {children}
    </p>
  );
}
