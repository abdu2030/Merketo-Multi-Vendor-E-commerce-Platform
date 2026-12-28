import type { ReactNode } from "react";
import { ShopFrame } from "@/components/shop/shop-frame";
import Link from "@/components/ui/link";
import { BusinessDetail, BUSINESS, MISSING } from "@/lib/business";

const PAGES = [
  { href: "/about", label: "About" },
  { href: "/returns", label: "Returns" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" }
];

/**
 * A page to read, such as the terms. The four of them lead to each other.
 * What they say is a promise about what the shop does, so change the words together with the code.
 */
export function WordsPage({ changed, children, intro, path, title }: { changed?: string; children: ReactNode; intro: ReactNode; path: string; title: string }) {
  return (
    <ShopFrame>
      <div className="page pt-6 lg:pt-10">
        <nav aria-label="About the shop" className="flex flex-wrap gap-2">
          {PAGES.map(({ href, label }) => (
            <Link aria-current={href === path ? "page" : undefined} className="chip" href={href} key={href}>
              {label}
            </Link>
          ))}
        </nav>
        <h1 className="mt-8 max-w-4xl text-5xl lg:text-6xl">{title}</h1>
        <p className="mt-5 max-w-2xl text-lg">{intro}</p>
        {changed ? <p className="mt-3 text-sm text-muted">Last changed on {changed}</p> : null}
        <div className="mt-10 lg:mt-14">{children}</div>
      </div>
    </ShopFrame>
  );
}

/** The heading on the left and the words on the right, or below each other on a phone. */
export function Words({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="grid gap-x-12 gap-y-4 border-t border-line py-8 lg:grid-cols-[1fr_2fr] lg:py-10">
      <h2 className="text-2xl">{title}</h2>
      <div className="grid max-w-2xl gap-4">{children}</div>
    </section>
  );
}

/** A short list where every line starts with what it is about. */
export function Facts({ facts }: { facts: [about: string, words: ReactNode][] }) {
  return (
    <dl className="grid gap-5">
      {facts.map(([about, words]) => (
        <div key={about}>
          <dt className="font-semibold">{about}</dt>
          <dd className="mt-1">{words}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Something about the business, or a gap that nobody can overlook. */
export function Business({ detail }: { detail: BusinessDetail }) {
  const words = BUSINESS[detail];

  if (!words) {
    return (
      <mark className="bg-marigold px-1 text-ink" data-gap={detail}>
        [{MISSING[detail]}]
      </mark>
    );
  }

  return detail === "email" ? (
    <a className="link" href={`mailto:${words}`}>
      {words}
    </a>
  ) : (
    words
  );
}
