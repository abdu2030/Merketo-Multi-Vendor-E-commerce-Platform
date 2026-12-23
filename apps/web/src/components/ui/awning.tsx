const stallColors = ["green", "tomato", "cobalt", "marigold", "sky"] as const;

export type AwningColor = (typeof stallColors)[number] | "ink";

/** Stalls can't choose a colour yet, so each one gets a colour from its web address and always keeps it. */
export function stallColor(slug: string): AwningColor {
  let sum = 0;

  for (const letter of slug) {
    sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  }

  return stallColors[sum % stallColors.length];
}

export function Awning({ className = "", color = "green", size }: { className?: string; color?: AwningColor; size?: "small" | "large" }) {
  return <span aria-hidden="true" className={`awning awning-${color} ${size ? `awning-${size}` : ""} ${className}`} />;
}

export function StallName({ className = "text-sm text-muted", store }: { className?: string; store: { name: string; slug: string } }) {
  return (
    <span className={`flex min-w-0 items-center gap-2 ${className}`}>
      <Awning color={stallColor(store.slug)} size="small" />
      <span className="truncate">{store.name}</span>
    </span>
  );
}
