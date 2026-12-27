"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Awning, AwningColor } from "@/components/ui/awning";
import { Close, Menu } from "@/components/ui/icons";
import { Logo } from "@/components/ui/logo";
import { SkipLink } from "@/components/ui/skip-link";

const MENU_ID = "work-menu";

export type WorkLink = { count?: number; href: string; label: string };

/** The side menu for running a stall or the marketplace. */
export function WorkShell({
  awning,
  children,
  label,
  links,
  title,
  viewLink
}: {
  awning: AwningColor;
  children: ReactNode;
  label: string;
  links: WorkLink[];
  title: string;
  viewLink: { href: string; label: string };
}) {
  const pathname = usePathname();
  const { signOut, user } = useAuth();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => setIsOpen(false), [pathname]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[236px_minmax(0,1fr)] print:block print:min-h-0">
      <SkipLink />
      <header className="border-line print:hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto lg:border-r">
        <Awning className="flex-none" color={awning} />
        <div className="flex items-center justify-between gap-4 px-4 py-3 lg:block lg:px-[22px] lg:pb-[18px] lg:pt-3.5">
          <div className="min-w-0">
            <p className="figure truncate text-[1.375rem]">{title}</p>
            <Link className="inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href={viewLink.href}>
              {viewLink.label}
            </Link>
          </div>
          <button
            aria-controls={MENU_ID}
            aria-expanded={isOpen}
            aria-label={isOpen ? "Close menu" : "Open menu"}
            className="-mr-2.5 p-2.5 lg:hidden"
            onClick={() => setIsOpen((open) => !open)}
            type="button"
          >
            {isOpen ? <Close size={24} /> : <Menu size={24} />}
          </button>
        </div>
        <div className={`flex-1 flex-col border-b border-line lg:flex lg:border-b-0 ${isOpen ? "flex" : "hidden"}`} id={MENU_ID}>
          <nav aria-label={label}>
            {links.map(({ count, href, label: name }) => (
              <Link
                aria-current={pathname === href || (pathname.startsWith(`${href}/`) && !links.some((link) => link.href.startsWith(`${href}/`))) ? "page" : undefined}
                className="flex h-11 items-center justify-between border-l-[3px] border-transparent pl-[13px] pr-4 aria-[current=page]:border-green aria-[current=page]:bg-linen aria-[current=page]:font-semibold hover:bg-linen focus-visible:-outline-offset-2 lg:pl-[19px] lg:pr-[22px]"
                href={href}
                key={href}
              >
                {name}
                {count ? <span className="font-semibold">{count}</span> : null}
              </Link>
            ))}
          </nav>
          <div className="mt-auto px-4 pb-5 pt-6 lg:px-[22px]">
            <p className="truncate text-sm font-medium">{user?.fullName}</p>
            <div className="mb-5 mt-1.5 flex gap-5 text-sm">
              <Link className="link" href="/dashboard">
                Your account
              </Link>
              <button className="link" onClick={() => void signOut()} type="button">
                Sign out
              </button>
            </div>
            <Logo small />
          </div>
        </div>
      </header>
      <main className="min-w-0 max-w-[1300px] px-4 pb-16 pt-6 sm:px-6 lg:px-11 lg:pt-8 print:max-w-none print:p-0" id="content" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
