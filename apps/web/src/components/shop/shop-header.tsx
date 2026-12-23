"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useCartCount } from "@/components/shop/use-cart-count";
import { useCategories } from "@/components/shop/use-categories";
import { Bag, Close, Menu, Person, Search } from "@/components/ui/icons";
import { Logo } from "@/components/ui/logo";
import type { Category } from "@/lib/categories";

const MENU_ID = "shop-menu";
const MOST_CATEGORIES = 7;

export type ShopHeaderProps = {
  /** The category, or "new", to underline in the menu. */
  active?: string;
  categories?: Category[];
  searchText?: string;
};

export function ShopHeader({ active, categories: initialCategories, searchText }: ShopHeaderProps) {
  const { isLoading, isSessionUnknown, signOut, user } = useAuth();
  const pathname = usePathname();
  const cartCount = useCartCount();
  const categories = useCategories(initialCategories).filter((category) => !category.parentId);
  const [menuOpen, setMenuOpen] = useState(false);
  const account = isSessionUnknown
    ? { href: "/dashboard", label: "Your account" }
    : isLoading || user
      ? { href: "/dashboard", label: "Account" }
      : { href: "/login", label: "Sign in" };
  const cartLabel = cartCount ? `Cart (${cartCount})` : "Cart";
  const showsSearchOnPhones = pathname === "/" || pathname === "/products";

  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    window.addEventListener("keydown", closeOnEscape);

    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);

  return (
    <header>
      <div className="on-dark hidden bg-ink text-sm text-paper lg:block">
        <div className="page flex items-center justify-between py-2">
          <p>Prices in US dollars</p>
          <div className="flex gap-7">
            <Link className="hover:underline" href="/dashboard/seller/apply">
              Open a stall
            </Link>
            <Link className="hover:underline" href="/dashboard/orders">
              Track an order
            </Link>
          </div>
        </div>
      </div>

      <div className="page grid h-[58px] grid-cols-[1fr_auto_1fr] items-center lg:flex lg:h-[88px] lg:gap-12">
        <button
          aria-controls={MENU_ID}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          className="-ml-2.5 w-fit p-2.5 lg:hidden"
          onClick={() => setMenuOpen((open) => !open)}
          type="button"
        >
          {menuOpen ? <Close size={24} /> : <Menu size={24} />}
        </button>
        <Logo />
        <SearchForm className="hidden flex-1 lg:block" searchText={searchText} />
        <div className="flex items-center gap-7 justify-self-end font-medium">
          <Link className="hidden items-center gap-2 underline-offset-4 hover:underline lg:flex" href={account.href}>
            <Person />
            {account.label}
          </Link>
          <Link aria-label={cartLabel} className="-mr-2 flex items-center gap-2 p-2 underline-offset-4 hover:underline lg:mr-0 lg:p-0" href="/cart">
            <Bag className="h-6 w-6 lg:h-[22px] lg:w-[22px]" />
            <span className="hidden lg:inline">{cartLabel}</span>
            {cartCount ? <span className="font-semibold lg:hidden">{cartCount}</span> : null}
          </Link>
        </div>
      </div>

      <nav aria-label="Shop" className="hidden h-[46px] border-y border-line lg:block">
        <div className="page flex h-full items-stretch gap-8 overflow-x-auto font-medium">
          <NavLink active={active === "new"} href="/products?sort=newest">
            New in
          </NavLink>
          {categories.slice(0, MOST_CATEGORIES).map((category) => (
            <NavLink active={active === category.slug} href={`/products?categorySlug=${category.slug}`} key={category.id}>
              {category.name}
            </NavLink>
          ))}
          <span className="flex-1" />
          <NavLink active={active === "gifts"} href="/products?maxPrice=50">
            Gifts under $50
          </NavLink>
        </div>
      </nav>

      {menuOpen ? (
        <nav aria-label="Menu" className="border-y border-line px-4 py-4 lg:hidden" id={MENU_ID}>
          {showsSearchOnPhones ? null : <SearchForm className="mb-3" />}
          <ul>
            <MenuLink href="/products?sort=newest" onClick={() => setMenuOpen(false)}>
              New in
            </MenuLink>
            {categories.map((category) => (
              <MenuLink href={`/products?categorySlug=${category.slug}`} key={category.id} onClick={() => setMenuOpen(false)}>
                {category.name}
              </MenuLink>
            ))}
            <MenuLink href="/products?maxPrice=50" onClick={() => setMenuOpen(false)}>
              Gifts under $50
            </MenuLink>
          </ul>
          <ul className="mt-3 border-t border-line pt-3">
            <MenuLink href={account.href}>{account.label}</MenuLink>
            {user ? <MenuLink href="/dashboard/orders">Orders</MenuLink> : null}
            <MenuLink href={user?.role === "SELLER" ? "/dashboard/seller" : "/dashboard/seller/apply"}>
              {user?.role === "SELLER" ? "Your stall" : "Open a stall"}
            </MenuLink>
            {user ? (
              <li>
                <button className="flex h-11 w-full items-center" onClick={() => void signOut()} type="button">
                  Sign out
                </button>
              </li>
            ) : null}
          </ul>
        </nav>
      ) : null}

      {showsSearchOnPhones ? (
        <div className="px-4 pb-3 lg:hidden">
          <SearchForm searchText={searchText} />
        </div>
      ) : null}
    </header>
  );
}

function SearchForm({ className = "", searchText = "" }: { className?: string; searchText?: string }) {
  return (
    <form action="/products" className={`relative ${className}`} role="search">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={20} />
      <input
        aria-label="Search products"
        className="field h-12 pl-11"
        defaultValue={searchText}
        key={searchText}
        name="q"
        placeholder="Search tumblers, running shoes, notebooks"
        type="search"
      />
    </form>
  );
}

function NavLink({ active, children, href }: { active: boolean; children: React.ReactNode; href: string }) {
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`flex items-center whitespace-nowrap border-b-[3px] pt-[3px] hover:border-ink focus-visible:-outline-offset-2 ${active ? "border-green" : "border-transparent"}`}
      href={href}
    >
      {children}
    </Link>
  );
}

function MenuLink({ children, href, onClick }: { children: React.ReactNode; href: string; onClick?: () => void }) {
  return (
    <li>
      <Link className="flex h-11 items-center" href={href} onClick={onClick}>
        {children}
      </Link>
    </li>
  );
}
