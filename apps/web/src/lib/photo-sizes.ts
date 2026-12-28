const UPLOADED = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;
const SHORTER_SIDES = [160, 320, 480, 800, 1200];
const WIDTHS = [480, 800, 1200, 1600, 2000];

/** Photos of our own, each with a smaller file per width beside it, such as marketplace-hero-800.webp. */
const OURS = ["/images/marketplace-hero.webp", "/images/catalog-collection.webp"];
const OUR_WIDTHS = [800, 1200];
const OUR_LARGEST = 1440;

/**
 * The sizes of a photo that a browser can choose from, so that a phone doesn't load one made for a large screen.
 * Undefined for a photo that only has one.
 *
 * Photos fill their frame, and a wide one loses its sides, so a frame needs a photo whose shorter side is as long as the
 * frame is wide. Where the shape of the photo is known, ask for its width instead.
 */
export function listSizes(src: string, measure: "shorter side" | "width" = "shorter side") {
  if (OURS.includes(src)) {
    return [...OUR_WIDTHS.map((width) => `${src.replace(".webp", `-${width}.webp`)} ${width}w`), `${src} ${OUR_LARGEST}w`].join(", ");
  }

  const [, start, rest] = src.match(UPLOADED) ?? [];

  if (!start) {
    return undefined;
  }

  return (measure === "width" ? WIDTHS : SHORTER_SIDES).map((size) => `${start}${resize(size, measure)}/f_auto/q_auto/${rest} ${size}w`).join(", ");
}

/**
 * Cloudinary makes the smaller photo when someone first asks for it. "Limit" never makes one larger than it was, and "pg_1"
 * takes the first picture of one that moves: Cloudinary refuses to measure those.
 */
function resize(size: number, measure: "shorter side" | "width") {
  return measure === "width" ? `pg_1/c_limit,w_${size}` : `pg_1/if_ar_gt_1:1/c_limit,h_${size}/if_else/c_limit,w_${size}/if_end`;
}
