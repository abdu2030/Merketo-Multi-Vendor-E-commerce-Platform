"use client";

import "./globals.css";
import { useEffect } from "react";
import { reportProblem } from "@/lib/report-problem";

/** For when not even the frame around every page works, so this one brings its own. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    if (!error.digest) {
      void reportProblem(error, "/");
    }
  }, [error]);

  return (
    <html lang="en">
      <body>
        <title>We couldn’t load this page</title>
        <main className="page py-16 lg:py-28">
          <h1 className="max-w-3xl text-4xl lg:text-6xl">We couldn’t load this page</h1>
          <p className="mt-5 max-w-xl text-lg">It’s us, not you. Wait a moment, then try again.</p>
          <button className="btn mt-8" onClick={() => location.reload()} type="button">
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
