import { listSizes } from "@/lib/photo-sizes";

/** A square-cornered photo on a plain backing. Without a photo, only the backing shows. */
export function Photo({
  alt,
  className = "",
  eager = false,
  sizes = "(min-width: 1024px) 25vw, 50vw",
  src
}: {
  alt: string;
  className?: string;
  eager?: boolean;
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
          loading={eager ? "eager" : "lazy"}
          sizes={eager ? sizes : `auto, ${sizes}`}
          src={src}
          srcSet={listSizes(src)}
        />
      ) : null}
    </span>
  );
}
