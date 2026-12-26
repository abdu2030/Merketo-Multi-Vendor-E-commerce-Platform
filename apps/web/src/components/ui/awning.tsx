import { NamedStall, StallColor, stallColors } from "@/lib/named-stall";

/** The marketplace itself also has a black one, for its administrators. */
export type AwningColor = StallColor | "INK";

/** The one the seller chose. Until then a stall gets a colour from its web address, and always keeps it. */
export function stallColor({ awningColor, slug }: Pick<NamedStall, "awningColor" | "slug">): StallColor {
  if (awningColor) {
    return awningColor;
  }

  let sum = 0;

  for (const letter of slug) {
    sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  }

  return stallColors[sum % stallColors.length];
}

export function Awning({ className = "", color = "GREEN", size }: { className?: string; color?: AwningColor; size?: "small" | "large" }) {
  return <span aria-hidden="true" className={`awning awning-${color.toLowerCase()} ${size ? `awning-${size}` : ""} ${className}`} />;
}

export function StallName({ className = "text-sm text-muted", store }: { className?: string; store: NamedStall }) {
  return (
    <span className={`flex min-w-0 items-center gap-2 ${className}`}>
      <Awning color={stallColor(store)} size="small" />
      <span className="truncate">{store.name}</span>
    </span>
  );
}
