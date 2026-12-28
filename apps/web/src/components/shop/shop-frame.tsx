import type { ReactNode } from "react";
import { ShopFooter } from "@/components/shop/shop-footer";
import { ShopHeader, ShopHeaderProps } from "@/components/shop/shop-header";
import { SkipLink } from "@/components/ui/skip-link";

/** The header and footer around every page a shopper sees. */
export function ShopFrame({ children, ...header }: ShopHeaderProps & { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <ShopHeader {...header} />
      {/* At least a screen tall below the header. A footer in sight would jump when what is above it has loaded. */}
      <main className="min-h-[calc(100svh-58px)] flex-1 lg:min-h-[calc(100svh-170px)]" id="content" tabIndex={-1}>
        {children}
      </main>
      <ShopFooter />
    </div>
  );
}
