import NextLink from "next/link";
import type { ComponentProps } from "react";

// These pages are made fresh for every visit, with what the API says at that moment.
const MADE_FRESH = /^\/(products|stalls|collections)(?=[/?#]|$)/;

/**
 * Next.js prepares every link on the screen in advance. For a page that is made fresh there is nothing to keep,
 * but preparing it still asks the API for its title: once for each product on a list.
 */
export default function Link({ href, ...props }: ComponentProps<typeof NextLink>) {
  const path = typeof href === "string" ? href : (href.pathname ?? "");

  return <NextLink href={href} prefetch={MADE_FRESH.test(path) ? false : null} {...props} />;
}
