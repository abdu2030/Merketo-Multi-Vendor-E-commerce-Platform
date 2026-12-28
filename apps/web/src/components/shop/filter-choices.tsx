import type { ReactNode } from "react";

const MOST_AT_FIRST = 6;

type Item = { label: string; picture?: ReactNode; value: string };

/** Tick as many as you like. A long list folds away after the first few. */
export function FilterChoices({ asChips = false, chosen, items, legend, name }: { asChips?: boolean; chosen: string[]; items: Item[]; legend: string; name: string }) {
  const isChosen = (value: string) => chosen.some((other) => isSame(other, value));
  // Something chosen before may be gone in this category. It stays here, so that it can be unticked.
  const all = [...items, ...chosen.filter((value) => !items.some((item) => isSame(item.value, value))).map((value) => ({ label: value, value }))];
  const most = asChips ? MOST_AT_FIRST * 2 : MOST_AT_FIRST;
  const rest = all.slice(most);

  if (!all.length) {
    return null;
  }

  const show = (some: Item[]) => (
    <div className={asChips ? "flex flex-wrap gap-2" : ""}>
      {some.map(({ label, picture, value }) => (
        <label className={asChips ? "chip chip-choice" : "flex min-h-9 w-fit max-w-full items-center gap-2.5"} key={value}>
          <input
            className={asChips ? "sr-only" : "tick"}
            defaultChecked={isChosen(value)}
            name={name}
            type="checkbox"
            value={value}
          />
          {picture}
          <span className="min-w-0 truncate">{label}</span>
        </label>
      ))}
    </div>
  );

  return (
    <fieldset className="min-w-0 border-t border-line py-5">
      <legend className={`float-left w-full font-semibold ${asChips ? "mb-2.5" : "mb-1"}`}>{legend}</legend>
      <div className="clear-both">
        {show(all.slice(0, most))}
        {rest.length ? (
          <details className={asChips ? "group mt-2" : "group"} open={rest.some(({ value }) => isChosen(value))}>
            <summary className="flex min-h-9 w-fit cursor-pointer items-center text-sm text-muted underline underline-offset-4 hover:text-ink">
              <span className="group-open:hidden">Show {rest.length} more</span>
              <span className="hidden group-open:inline">Show fewer</span>
            </summary>
            {show(rest)}
          </details>
        ) : null}
      </div>
    </fieldset>
  );
}

const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

const colours: Record<string, string> = {
  beige: "#D9C6A3",
  black: "#1B1F1E",
  blue: "#2F62C9",
  brown: "#7A4E2E",
  burgundy: "#6B1F2E",
  charcoal: "#3C4143",
  clay: "#B5654A",
  cobalt: "#2447B5",
  cream: "#F3EAD3",
  gold: "#C99A2E",
  gray: "#8B918E",
  green: "#2A7A4F",
  grey: "#8B918E",
  ivory: "#F6F1E1",
  midnight: "#1B2340",
  mustard: "#D2A02A",
  natural: "#E2D3B5",
  navy: "#1D2B53",
  oak: "#B98B56",
  olive: "#6B7136",
  orange: "#E07B2C",
  oxblood: "#6A1F22",
  pink: "#E59AAF",
  purple: "#6E4A8E",
  red: "#C0342B",
  rust: "#A8492A",
  sage: "#9DB08F",
  sand: "#D8C29D",
  silver: "#C3C8C9",
  sky: "#8FC3E8",
  tan: "#C49A6C",
  teal: "#1F7A7A",
  terracotta: "#C0694A",
  turquoise: "#3DB5B0",
  walnut: "#5C3D28",
  white: "#FFFFFF",
  yellow: "#F2C833"
};

/** Sellers type their colours, so an unusual one has a name but no dot. */
export function ColourDot({ name }: { name: string }) {
  const known = name.toLowerCase().split(/[^a-z]+/).find((word) => colours[word]);

  return <span aria-hidden="true" className="h-5 w-5 flex-none rounded-full border border-edge" style={known ? { background: colours[known] } : { visibility: "hidden" }} />;
}
