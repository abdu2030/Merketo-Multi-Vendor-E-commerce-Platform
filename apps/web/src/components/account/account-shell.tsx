"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { ReactNode, useEffect, useRef } from "react";
import { useUnreadChats, useUnreadNotifications } from "@/components/account/use-unread";
import { useAuth } from "@/components/auth/auth-provider";
import { ShopFrame } from "@/components/shop/shop-frame";
import type { AuthUser } from "@/lib/auth";

type AccountLink = { count?: number; href: string; label: string };

/** A buyer's own pages, inside the shop. */
export function AccountShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { signOut, user } = useAuth();
  const links = linksFor(user?.role, useUnreadChats(), useUnreadNotifications());
  const nav = useRef<HTMLElement>(null);

  // On a phone the links scroll sideways, so bring the current one into view.
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>("[aria-current]");

    if (nav.current && current) {
      nav.current.scrollLeft = current.offsetLeft - (nav.current.clientWidth - current.clientWidth) / 2;
    }
  }, [pathname]);

  return (
    <ShopFrame>
      <div className="page grid grid-cols-[minmax(0,1fr)] gap-6 pt-5 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-14 lg:pt-10 print:block print:p-0">
        <div className="print:hidden">
          <p className="hidden truncate border-b border-line pb-4 lg:block">
            <span className="block truncate font-semibold">{user?.fullName}</span>
            <span className="block truncate text-sm text-muted">{user?.email}</span>
          </p>
          <nav
            aria-label="Your account"
            className="relative -mx-4 flex overflow-x-auto border-b border-line px-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:border-b-0 lg:px-0"
            ref={nav}
          >
            {links.map(({ count, href, label }) => (
              <Link
                aria-current={isCurrent(pathname, href) ? "page" : undefined}
                className="flex h-12 flex-none items-center justify-between gap-2 whitespace-nowrap border-b-[3px] border-transparent px-3 aria-[current=page]:border-green aria-[current=page]:font-semibold hover:bg-linen focus-visible:-outline-offset-2 lg:h-11 lg:border-b-0 lg:border-l-[3px] lg:px-4 lg:aria-[current=page]:bg-linen"
                href={href}
                key={href}
              >
                {label}
                {count ? <span className="font-semibold">{count}</span> : null}
              </Link>
            ))}
          </nav>
          <button className="link mt-5 hidden px-[19px] py-1 text-sm lg:block" onClick={() => void signOut()} type="button">
            Sign out
          </button>
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </ShopFrame>
  );
}

function linksFor(role: AuthUser["role"] | undefined, unreadChats: number, unreadNotifications: number): AccountLink[] {
  const links: AccountLink[] = [
    { href: "/dashboard", label: "Overview" },
    { href: "/dashboard/orders", label: "Orders" },
    { count: unreadChats, href: "/dashboard/messages", label: "Messages" }
  ];

  if (role && role !== "ADMIN") {
    links.push({ count: unreadNotifications, href: "/dashboard/notifications", label: "Notifications" });
  }

  links.push({ href: "/dashboard/following", label: "Stalls you follow" }, { href: "/dashboard/profile", label: "Your details" });

  if (role === "SELLER") {
    links.push({ href: "/dashboard/seller", label: "Your stall" });
  } else if (role === "PENDING_SELLER") {
    links.push({ href: "/dashboard/seller/status", label: "Your application" });
  } else if (role === "ADMIN") {
    links.push({ href: "/dashboard/admin", label: "Run the marketplace" });
  } else if (role === "SUPPORT") {
    links.push({ href: "/dashboard/admin/orders", label: "Help buyers" });
  } else {
    links.push({ href: "/dashboard/seller/apply", label: "Open a stall" });
  }

  return links;
}

function isCurrent(pathname: string, href: string) {
  return pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
}
