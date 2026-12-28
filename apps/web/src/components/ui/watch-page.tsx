"use client";

import { useEffect } from "react";
import { usePageName } from "@/components/ui/use-page-name";
import { reportProblem } from "@/lib/report-problem";

/** Hears when something on a page breaks without taking the page away, such as a button that does nothing. */
export function WatchPage() {
  const page = usePageName();

  useEffect(() => {
    // Extensions of the browser make mistakes in our pages as well.
    const ours = `${location.origin}/_next/`;
    const onError = ({ error, filename }: ErrorEvent) => {
      if (error && filename.startsWith(ours)) {
        void reportProblem(error, page);
      }
    };
    const onRejection = ({ reason }: PromiseRejectionEvent) => {
      if (reason instanceof Error && reason.stack?.includes(ours)) {
        void reportProblem(reason, page);
      }
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [page]);

  return null;
}
