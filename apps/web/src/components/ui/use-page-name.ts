"use client";

import { useParams, usePathname } from "next/navigation";

/** What Next.js calls this page, such as "/products/[slug]", so that nobody sees which product it was. */
export function usePageName() {
  const path = usePathname();
  const params = Object.entries(useParams() ?? {});

  return path
    .split("/")
    .map((part) => {
      const [name] = params.find(([, value]) => [value].flat().some((one) => one === part || one === decoded(part))) ?? [];

      return name ? `[${name}]` : part;
    })
    .join("/");
}

function decoded(part: string) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
