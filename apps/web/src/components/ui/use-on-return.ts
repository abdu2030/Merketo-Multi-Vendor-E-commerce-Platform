import { useEffect } from "react";

/** Runs when someone comes back to this window, because they may have changed something in another one. */
export function useOnReturn(run: () => unknown) {
  useEffect(() => {
    const listener = () => void run();
    window.addEventListener("focus", listener);

    return () => window.removeEventListener("focus", listener);
  }, [run]);
}
