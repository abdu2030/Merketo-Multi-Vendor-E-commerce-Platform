/** A square-cornered photo on a plain backing. Without a photo, only the backing shows. */
export function Photo({
  alt,
  className = "",
  eager = false,
  src
}: {
  alt: string;
  className?: string;
  eager?: boolean;
  src?: string | null;
}) {
  return (
    <span className={`relative block overflow-hidden bg-linen ${className}`}>
      {src ? (
        <img alt={alt} className="absolute inset-0 h-full w-full object-cover" loading={eager ? "eager" : "lazy"} src={src} />
      ) : null}
    </span>
  );
}
