"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useOwnData } from "@/components/auth/use-own-data";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { StatusText } from "@/components/ui/status";
import { useLeaveWarning } from "@/components/ui/use-leave-warning";
import { useOnReturn } from "@/components/ui/use-on-return";
import { ApiError } from "@/lib/api";
import { plural, problemsFrom } from "@/lib/format";
import { COUNT_PROBLEM, isCount } from "@/lib/option-form";
import { changeStock, getStock, type ProductStock } from "@/lib/seller-products";

/** The same number that the Today page and stock alerts call low. */
const FEW_LEFT = 5;

const filters = {
  all: { label: "Everything", isShown: () => true },
  low: { label: "Running low", isShown: (left: number) => left > 0 && left <= FEW_LEFT },
  none: { label: "Sold out", isShown: (left: number) => left === 0 }
};

type Line = { key: string; name: string; now: number; productId: string; variantId?: string };
/** What the seller typed, and how many there were at that moment. */
type Typed = Record<string, { seen: number; text: string }>;

/** New numbers for many products at once. They are saved together. */
export function StockList() {
  const { accessToken } = useAuth();
  const { change, data: products, error: loadError, isLoading, reload } = useOwnData(getStock, "We couldn’t load your stock. Please try again.");
  const [typed, setTyped] = useState<Typed>({});
  const [filter, setFilter] = useState<keyof typeof filters>("all");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const lines = (products ?? []).flatMap(listLines);
  const changed = lines.filter(({ key, now }) => key in typed && typed[key].text.trim() !== String(now));
  const wrong = changed.filter(({ key }) => !isCount(typed[key].text));
  const words = search.trim().toLowerCase();
  // Something that was just typed stays in sight, also when it doesn't fit the filter any more.
  const shown = (products ?? []).filter(
    (product) => product.title.toLowerCase().includes(words) && listLines(product).some(({ key, now }) => key in typed || filters[filter].isShown(now))
  );

  const isListed = Boolean(products);

  useEffect(() => {
    // The page for today links to one product, which is only here once the list is.
    const row = isListed ? document.getElementById(window.location.hash.slice(1)) : null;
    row?.scrollIntoView();
    // Start at the size or colour that is running out.
    [...(row?.querySelectorAll("input") ?? [])].find(({ value }) => Number(value) <= FEW_LEFT)?.focus();
  }, [isListed]);

  useLeaveWarning(changed.length > 0);
  useOnReturn(useCallback(() => reload(), [reload]));

  function type({ key, now }: Line, text: string) {
    setSuccess("");
    setTyped((current) => ({ ...current, [key]: { seen: current[key]?.seen ?? now, text } }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (wrong.length) {
      return setError(`${wrong.map(({ name }) => name).join("; ")}: ${COUNT_PROBLEM.toLowerCase()}`);
    }

    setIsSaving(true);

    try {
      const saved = await changeStock(
        changed.map(({ key, productId, variantId }) => ({ productId, seen: typed[key].seen, stockQuantity: Number(typed[key].text), variantId })),
        accessToken ?? ""
      );
      change((current) => current && current.map((product) => saved.find(({ id }) => id === product.id) ?? product));
      // Numbers that were typed in the meantime wait for the next save.
      setTyped((current) =>
        Object.fromEntries(Object.entries(current).flatMap(([key, { seen, text }]) => (typed[key]?.text === text ? [] : [[key, { seen: key in typed ? Number(typed[key].text) : seen, text }]])))
      );
      setSuccess(`Saved. ${plural(changed.length, "number")} changed.`);
    } catch (caught) {
      // Something was sold, or a product was deleted on another device.
      const isOld = caught instanceof ApiError && (caught.status === 409 || caught.status === 404);
      const newest = isOld ? await getStock(accessToken ?? "").catch(() => null) : null;

      if (newest) {
        change(newest);
        // The seller sees the new numbers now, next to the ones they typed.
        setTyped((current) => Object.fromEntries(newest.flatMap(listLines).flatMap(({ key, now }) => (key in current ? [[key, { ...current[key], seen: now }]] : []))));
      }

      setError(problemsFrom(caught, "We couldn’t save your stock. Please try again."));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <Link className="py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href="/dashboard/seller/products">
        Your products
      </Link>
      <div className="mt-2">
        <PageHead title="Stock">Type how many you have now, then save everything together.</PageHead>
      </div>
      {products?.length ? (
        <form onSubmit={(event) => void save(event)}>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <input
              aria-label="Find a product"
              className="field h-11 max-w-xs sm:h-[38px]"
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => (event.key === "Enter" ? event.preventDefault() : undefined)}
              placeholder="Find a product"
              type="search"
              value={search}
            />
            <div className="flex flex-wrap gap-2">
              {(Object.keys(filters) as (keyof typeof filters)[]).map((name) => (
                <button aria-pressed={filter === name} className="chip" key={name} onClick={() => setFilter(name)} type="button">
                  {filters[name].label}
                </button>
              ))}
            </div>
          </div>
          {shown.length ? (
            <ul className="mt-6 border-b border-line">
              {shown.map((product) => (
                <StockRow key={product.id} onType={type} product={product} typed={typed} />
              ))}
            </ul>
          ) : (
            <p className="mt-6 border-y border-line py-10 text-muted">{words ? "No product has that in its name." : filter === "none" ? "Nothing is sold out." : "Nothing is running low."}</p>
          )}
          <div className="bottom-bar sticky bottom-0 z-10 -mx-4 grid gap-3 border-line bg-paper px-4 py-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
            {error || loadError ? <Notice>{error || loadError}</Notice> : null}
            {success ? <Notice tone="good">{success}</Notice> : null}
            <div className="flex items-center gap-6">
              <button className="btn" disabled={isSaving || !changed.length} type="submit">
                {isSaving ? "Saving..." : changed.length ? `Save ${plural(changed.length, "change")}` : "Save changes"}
              </button>
              {changed.length && !isSaving ? (
                <button className="link" onClick={() => setTyped({})} type="button">
                  Undo
                </button>
              ) : null}
            </div>
          </div>
        </form>
      ) : products ? (
        <div className="mt-6">
          <Empty
            action={
              <Link className="btn" href="/dashboard/seller/products/new">
                Add a product
              </Link>
            }
            title="Nothing to count yet"
          >
            Once you have products, you can change how many are left here.
          </Empty>
        </div>
      ) : isLoading ? (
        <Loading>Loading your stock...</Loading>
      ) : (
        <Notice className="mt-6">
          {loadError}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      )}
    </>
  );
}

function StockRow({ onType, product, typed }: { onType: (line: Line, text: string) => void; product: ProductStock; typed: Typed }) {
  const { id, images, optionNames, status, title } = product;

  return (
    <li className="scroll-mt-4 border-t border-line py-3.5 sm:flex sm:gap-4" id={id}>
      <div className="flex min-w-0 items-center gap-4 sm:w-[300px] sm:flex-none sm:self-start">
        <Photo alt="" className="h-[52px] w-[52px] flex-none" src={images[0]?.url} />
        <div className="min-w-0">
          <h2 className="truncate font-sans text-base font-medium tracking-normal">{title}</h2>
          {status === "APPROVED" ? null : (
            <p className="text-sm">
              <StatusText status={status} />
            </p>
          )}
        </div>
      </div>
      <div aria-label={title} className={`mt-3 grid flex-1 gap-3 sm:mt-0 ${optionNames.length ? "grid-cols-2 md:grid-cols-3 xl:grid-cols-4" : ""}`} role="group">
        {listLines(product).map((line) => {
          const isTyped = line.key in typed && typed[line.key].text.trim() !== String(line.now);

          return (
            <label className="flex flex-col justify-end text-sm" key={line.key}>
              {optionNames.length ? <span className="mb-1 break-words font-medium">{line.name}</span> : <span className="sr-only">How many {title}</span>}
              <input
                className={`field h-11 max-w-[120px] ${isTyped ? "border-2 border-ink font-semibold" : ""}`}
                inputMode="numeric"
                onChange={(event) => onType(line, event.target.value)}
                value={typed[line.key]?.text ?? line.now}
              />
              <span className={`mt-1 ${optionNames.length ? "min-h-[1.45em]" : ""} ${isTyped || line.now > FEW_LEFT ? "text-muted" : "font-semibold text-tomato"}`}>
                {isTyped ? `${line.now} now` : line.now > FEW_LEFT ? "" : line.now ? "Running low" : "Sold out"}
              </span>
            </label>
          );
        })}
      </div>
    </li>
  );
}

/** One line for each thing that is counted: every choice of a product with options, or the product itself. */
function listLines({ id, optionNames, stockQuantity, title, variants }: ProductStock): Line[] {
  return optionNames.length
    ? variants.map((variant) => ({ key: `${id} ${variant.id}`, name: variant.optionValues.join(", "), now: variant.stockQuantity, productId: id, variantId: variant.id }))
    : [{ key: id, name: title, now: stockQuantity, productId: id }];
}
