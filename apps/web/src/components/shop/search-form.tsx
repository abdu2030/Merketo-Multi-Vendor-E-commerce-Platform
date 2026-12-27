"use client";

import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { KeyboardEvent, ReactNode, useEffect, useId, useState } from "react";
import { Awning, stallColor } from "@/components/ui/awning";
import { Search } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { formatMoney, plural } from "@/lib/format";
import { getSuggestions, Suggestions } from "@/lib/search";

const TYPING_PAUSE_MS = 200;

type Choice = { href: string; picture: ReactNode; label: string; note: string };

/** Suggests things while someone types. Without scripts, or when the suggestions fail, it is still a plain search box. */
export function SearchForm({ className = "", searchText = "" }: { className?: string; searchText?: string }) {
  const router = useRouter();
  const listId = useId();
  const [text, setText] = useState(searchText);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const choices = suggestions ? listChoices(suggestions) : [];
  const showsList = isOpen && choices.length > 0;

  useEffect(() => {
    setHighlighted(-1);

    if (!isOpen || text.trim().length < 2) {
      setSuggestions(null);
      return;
    }

    const request = new AbortController();
    const pause = setTimeout(() => {
      getSuggestions(text, request.signal)
        .then(setSuggestions)
        .catch(() => {
          if (!request.signal.aborted) {
            setSuggestions(null);
          }
        });
    }, TYPING_PAUSE_MS);

    return () => {
      clearTimeout(pause);
      request.abort();
    };
  }, [isOpen, text]);

  useEffect(() => {
    // A long list scrolls inside its own box.
    document.getElementById(`${listId}-${highlighted}`)?.scrollIntoView({ block: "nearest" });
  }, [highlighted, listId]);

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && showsList) {
      // The first press only closes the list. The browser empties the box on the next one.
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
    } else if (showsList && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();

      // One extra place, for the box itself.
      const places = choices.length + 1;
      const step = event.key === "ArrowDown" ? 1 : -1;

      setHighlighted((current) => ((current + 1 + step + places) % places) - 1);
    } else if (event.key === "ArrowDown") {
      setIsOpen(true);
    } else if (event.key === "Enter" && showsList && choices[highlighted]) {
      event.preventDefault();
      setIsOpen(false);
      router.push(choices[highlighted].href);
    }
  }

  return (
    <form
      action="/products"
      className={`relative ${className}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsOpen(false);
        }
      }}
      role="search"
    >
      <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={20} />
      <input
        aria-activedescendant={showsList && highlighted >= 0 ? `${listId}-${highlighted}` : undefined}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={showsList}
        aria-label="Search products"
        autoComplete="off"
        className="field h-12 pl-11"
        name="q"
        onChange={(event) => {
          setText(event.target.value);
          setIsOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder="Search tumblers, running shoes, a stall"
        role="combobox"
        type="search"
        value={text}
      />
      <p className="sr-only" role="status">
        {showsList ? `${plural(choices.length, "suggestion")}. Use the arrow keys to choose one.` : ""}
      </p>
      <div
        className={`absolute inset-x-0 top-full z-30 mt-1 max-h-[60vh] overflow-y-auto rounded border border-edge bg-paper py-2 ${showsList ? "" : "hidden"}`}
        // Keeps the keyboard in the box, so the list doesn't close before the click arrives.
        onMouseDown={(event) => event.preventDefault()}
      >
        {suggestions?.correctedSearch ? <p className="px-4 pb-2 pt-1 text-sm text-muted">Showing “{suggestions.correctedSearch}”</p> : null}
        <div aria-label="Suggestions" id={listId} role="listbox">
          {showsList
            ? choices.map(({ href, label, note, picture }, index) => (
                <Link
                  aria-selected={index === highlighted}
                  className={`flex min-h-12 items-center gap-3 px-4 py-1.5 hover:bg-linen ${index === highlighted ? "bg-linen" : ""}`}
                  href={href}
                  id={`${listId}-${index}`}
                  key={href}
                  onClick={() => setIsOpen(false)}
                  prefetch={false}
                  role="option"
                  tabIndex={-1}
                >
                  <span className="flex w-10 flex-none justify-center">{picture}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
                  <span className="flex-none text-sm text-muted">{note}</span>
                </Link>
              ))
            : null}
        </div>
      </div>
    </form>
  );
}

function listChoices({ categories, products, stalls }: Suggestions): Choice[] {
  return [
    ...products.map(({ currency, hasSeveralPrices, image, priceCents, slug, title }) => ({
      href: `/products/${slug}`,
      label: title,
      note: `${hasSeveralPrices ? "From " : ""}${formatMoney(priceCents, currency)}`,
      picture: <Photo alt="" className="h-10 w-10" isFirst sizes="40px" src={image?.url} />
    })),
    ...stalls.map((stall) => ({
      href: `/stalls/${encodeURIComponent(stall.slug)}`,
      label: stall.name,
      note: "Stall",
      picture: <Awning color={stallColor(stall)} size="small" />
    })),
    ...categories.map(({ name, slug }) => ({
      href: `/products?categorySlug=${encodeURIComponent(slug)}`,
      label: name,
      note: "Category",
      picture: <Search className="text-muted" size={18} />
    }))
  ];
}
