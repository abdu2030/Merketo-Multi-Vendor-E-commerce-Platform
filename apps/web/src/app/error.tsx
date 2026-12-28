"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useTransition } from "react";
import Link from "@/components/ui/link";
import { usePageName } from "@/components/ui/use-page-name";
import { reportProblem } from "@/lib/report-problem";

// Every page has this one at hand, so the header and footer are only loaded when something goes wrong.
const Frame = dynamic<{ children: ReactNode }>(() =>
  import("@/components/shop/shop-frame").then(
    ({ ShopFrame }) => ShopFrame,
    () => JustThePage
  )
);

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const page = usePageName();
  const [isTrying, startTrying] = useTransition();

  useEffect(() => {
    // With a digest it went wrong on the web server, which has reported it with the real reason.
    if (!error.digest) {
      void reportProblem(error, page);
    }
  }, [error, page]);

  function tryAgain() {
    startTrying(() => {
      // Asks the server for the page again. Without this, it would only show the same mistake.
      router.refresh();
      reset();
    });
  }

  return (
    <Frame>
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
    </Frame>
  );
}

/** For when the header can't be loaded either. */
function JustThePage({ children }: { children: ReactNode }) {
  return <main id="content">{children}</main>;
}
