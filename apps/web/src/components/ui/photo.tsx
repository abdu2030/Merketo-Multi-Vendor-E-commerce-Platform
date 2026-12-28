import { listSizes } from "@/lib/photo-sizes";

/** A square-cornered photo on a plain backing. Without a photo, only the backing shows. */
export function Photo({
  alt,
  className = "",
  isFirst = false,
  sizes = "(min-width: 1024px) 25vw, 50vw",
  src
}: {
  alt: string;
  className?: string;
  /** People see it before they scroll, so it can't wait. */
  isFirst?: boolean;
  /** How wide the frame is. Many browsers measure that themselves for a photo that can wait. */
  sizes?: string;
  src?: string | null;
}) {
  return (
    <span className={`relative block overflow-hidden bg-linen ${className}`}>
      {src ? (
        <img
          alt={alt}
          className="absolute inset-0 h-full w-full object-cover"
          fetchPriority={isFirst ? "high" : undefined}
          loading={isFirst ? "eager" : "lazy"}
          sizes={isFirst ? sizes : `auto, ${sizes}`}
          src={src}
          srcSet={listSizes(src)}
        />
      ) : null}
    </span>
  );
}
