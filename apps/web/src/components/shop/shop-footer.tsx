import Link from "@/components/ui/link";
import { BRAND } from "@/lib/brand";

const columns = [
  {
    title: "Shop",
    links: [
      { href: "/products?sort=newest", label: "New in" },
      { href: "/products?sort=rating_desc", label: "Best reviewed" },
      { href: "/products?maxPrice=50", label: "Gifts under $50" },
      { href: "/products", label: "Everything" },
      { href: "/stalls", label: "All stalls" }
    ]
  },
  {
    title: "Help",
    links: [
      { href: "/track", label: "Track an order" },
      { href: "/returns", label: "Returns" },
      { href: "/password-reset", label: "Reset your password" },
      { href: "/verify-email", label: "Confirm your email" }
    ]
  },
  {
    title: "Selling",
    links: [
      { href: "/dashboard/seller/apply", label: "Open a stall" },
      { href: "/dashboard/seller/status", label: "Your application" },
      { href: "/dashboard/seller", label: "Your stall" }
    ]
  },
  {
    title: BRAND,
    links: [
      { href: "/about", label: "About" },
      { href: "/terms", label: "Terms" },
      { href: "/privacy", label: "Privacy" }
    ]
  }
];

export function ShopFooter() {
  return (
    <footer className="on-dark mt-20 bg-green text-paper lg:mt-24 print:hidden">
      <div className="page grid grid-cols-2 gap-10 py-12 sm:grid-cols-4 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr] lg:gap-12 lg:py-14">
        <div className="col-span-full lg:col-span-1">
          <h2 className="max-w-[420px] text-4xl">Make something good? Open a stall.</h2>
          <Link className="btn btn-marigold mt-6" href="/dashboard/seller/apply">
            Apply to sell
          </Link>
        </div>
        {columns.map(({ links, title }) => (
          <nav aria-label={`${title} links`} key={title}>
            <h3 className="font-sans text-base font-semibold tracking-normal">{title}</h3>
            <ul className="mt-1">
              {links.map(({ href, label }) => (
                <li key={href}>
                  <Link className="inline-block py-1.5 underline-offset-4 hover:underline" href={href}>
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
