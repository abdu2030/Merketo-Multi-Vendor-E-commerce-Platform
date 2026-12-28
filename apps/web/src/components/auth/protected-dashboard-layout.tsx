"use client";

import Link from "@/components/ui/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useRef } from "react";
import { AccountShell } from "@/components/account/account-shell";
import { AdminShell } from "@/components/admin/admin-shell";
import { SellerShell } from "@/components/sellers/seller-shell";
import { SimpleFrame } from "@/components/shop/simple-frame";
import { Empty, Loading } from "@/components/ui/states";
import { readPlace, signInPath } from "@/lib/after-sign-in";
import { AccountCard } from "./account-card";
import { useAuth } from "./auth-provider";
import { SessionRetry } from "./session-retry";

// Anyone signed in can open these two. The rest of /dashboard/seller is for approved stalls.
const OPEN_SELLER_PAGES = ["/dashboard/seller/apply", "/dashboard/seller/status"];

// What support staff can open. The rest of /dashboard/admin is for administrators.
const SUPPORT_PAGES = /^\/dashboard\/admin\/(messages|orders)(\/|$)/;

export function ProtectedDashboardLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoading, isSessionUnknown, isSigningOut } = useAuth();

  const hasLeft = useRef(false);

  useEffect(() => {
    // Whoever signs in after someone signed out can be somebody else.
    hasLeft.current ||= isSigningOut;

    if (!isLoading && !isSessionUnknown && !user) {
      // Most emails lead to a page in here. Without its search, a page can show something else, such as all packing slips instead of one.
      router.replace(signInPath(hasLeft.current || window.location.search ? undefined : readPlace(pathname.slice(1))));
    }
  }, [isLoading, isSessionUnknown, isSigningOut, pathname, router, user]);

  if (isSessionUnknown) {
    return (
      <AccountCard title={isSigningOut ? "We couldn’t finish signing you out" : "We couldn’t load your account"}>
        <SessionRetry lead={isSigningOut ? "You may still be signed in on this device." : undefined} />
      </AccountCard>
    );
  }

  if (isLoading || !user) {
    return (
      <SimpleFrame>
        <div className="page">
          <Loading>{isSigningOut ? "Signing you out..." : "Loading your account..."}</Loading>
        </div>
      </SimpleFrame>
    );
  }

  if (user.role === "ADMIN" && pathname.startsWith("/dashboard/admin/home/preview")) {
    // It looks like the shop, so it has no side menu.
    return children;
  }

  if (user.role === "SUPPORT" && pathname.startsWith("/dashboard/admin")) {
    return (
      <AdminShell>
        {SUPPORT_PAGES.test(pathname) ? (
          children
        ) : (
          <Empty
            action={
              <Link className="btn" href="/dashboard/admin/orders">
                See the orders
              </Link>
            }
            isPage
            title="This page is for administrators"
          />
        )}
      </AdminShell>
    );
  }

  if (pathname.startsWith("/dashboard/admin")) {
    return user.role === "ADMIN" ? (
      <AdminShell>{children}</AdminShell>
    ) : (
      <AccountShell>
        <Empty
          action={
            <Link className="btn" href="/dashboard">
              Go to your account
            </Link>
          }
          isPage
          title="This page is for the marketplace team"
        />
      </AccountShell>
    );
  }

  if (user.role === "SUPPORT" && pathname.startsWith("/dashboard/seller")) {
    return (
      <AccountShell>
        <Empty
          action={
            <Link className="btn" href="/dashboard/admin/orders">
              See the orders
            </Link>
          }
          isPage
          title="This account can’t have a stall"
        >
          You help buyers, and see every stall’s orders. To sell here, use another account.
        </Empty>
      </AccountShell>
    );
  }

  if (pathname.startsWith("/dashboard/seller") && !OPEN_SELLER_PAGES.includes(pathname)) {
    return user.role === "SELLER" ? (
      <SellerShell>{children}</SellerShell>
    ) : (
      <AccountShell>
        <Empty
          action={
            <>
              <Link className="btn" href="/dashboard/seller/apply">
                Apply to sell
              </Link>
              <Link className="link" href="/dashboard/seller/status">
                Check your application
              </Link>
            </>
          }
          isPage
          title="You don’t have a stall yet"
        >
          Tell us what you make or sell. Once we approve it, you can set up your stall.
        </Empty>
      </AccountShell>
    );
  }

  return <AccountShell>{children}</AccountShell>;
}
