"use client";

import Link from "@/components/ui/link";
import { ShopFrame } from "@/components/shop/shop-frame";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <ShopFrame>
      <div className="page py-16 lg:py-28">
        <h1 className="max-w-3xl text-4xl lg:text-6xl">We couldn’t load this page</h1>
        <p className="mt-5 max-w-xl text-lg">It’s us, not you. Wait a moment, then try again.</p>
        <div className="mt-8 flex flex-wrap items-center gap-6">
          <button className="btn" onClick={reset} type="button">
            Try again
          </button>
          <Link className="link" href="/">
            Go to the home page
          </Link>
        </div>
      </div>
    </ShopFrame>
  );
}
