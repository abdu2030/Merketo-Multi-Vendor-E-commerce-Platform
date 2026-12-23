"use client";

import { ReactNode, useEffect, useRef } from "react";
import { SimpleFrame } from "@/components/shop/simple-frame";
import { Awning } from "@/components/ui/awning";
import { Notice } from "@/components/ui/states";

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
    <SimpleFrame>
      <Awning />
      <section className="mx-auto w-full max-w-[480px] px-4 py-10 sm:px-6 lg:py-16">
        <h1 className="text-4xl outline-none lg:text-5xl" ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {children}
      </section>
    </SimpleFrame>
  );
}

export function AccountText({ children }: { children: ReactNode }) {
  return <p className="mt-4">{children}</p>;
}

export function AccountError({ children }: { children: ReactNode }) {
  return <Notice>{children}</Notice>;
}
