"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ShopFrame } from "@/components/shop/shop-frame";
import Link from "@/components/ui/link";

export default function ErrorPage({ reset }: { reset: () => void }) {
  const router = useRouter();
  const [isTrying, startTrying] = useTransition();

  function tryAgain() {
    startTrying(() => {
      // Asks the server for the page again. Without this, it would only show the same mistake.
      router.refresh();
      reset();
    });
  }

  return (
    <ShopFrame>
      <div className="page py-16 lg:py-28">
        <h1 className="max-w-3xl text-4xl lg:text-6xl">We couldn’t load this page</h1>
        <p className="mt-5 max-w-xl text-lg">It’s us, not you. Wait a moment, then try again.</p>
        <div className="mt-8 flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isTrying} onClick={tryAgain} type="button">
            {isTrying ? "Trying again..." : "Try again"}
          </button>
          <Link className="link" href="/">
            Go to the home page
          </Link>
        </div>
      </div>
    </ShopFrame>
  );
}
