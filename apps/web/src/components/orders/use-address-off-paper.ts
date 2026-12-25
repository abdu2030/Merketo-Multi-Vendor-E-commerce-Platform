import { useEffect } from "react";

const PRINTED_ADDRESS = "/";

/** Browsers print the address of a page on the paper. Whoever has this one can see and cancel the order, so it stays off. */
export function useAddressOffPaper() {
  useEffect(() => {
    let address: string | null = null;
    // The state has to stay the same, or the router believes that someone went to another page.
    const change = (to: string) => window.history.replaceState(window.history.state, "", to);

    const hide = () => {
      address ??= window.location.href;
      change(PRINTED_ADDRESS);
    };

    const bringBack = () => {
      if (address) {
        change(address);
        address = null;
      }
    };

    window.addEventListener("beforeprint", hide);
    window.addEventListener("afterprint", bringBack);

    return () => {
      bringBack();
      window.removeEventListener("beforeprint", hide);
      window.removeEventListener("afterprint", bringBack);
    };
  }, []);
}
