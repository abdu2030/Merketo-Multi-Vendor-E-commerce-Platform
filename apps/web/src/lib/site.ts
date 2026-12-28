import type { Metadata } from "next";
import { BRAND } from "./brand";

/** This site's own address. Vercel sets the second one by itself. Anywhere else, set SITE_URL. */
export const SITE_URL = (
  process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`) ||
  "http://localhost:3000"
).replace(/\/+$/, "");

export const HOME_TITLE = `${BRAND} | Everything here has a maker`;
export const HOME_DESCRIPTION = "Ceramics, textiles, fashion and everyday goods, sent by the independent stalls that make and choose them.";

/** For pages that belong to one person, or that lead nowhere useful. */
export const unlisted: Metadata["robots"] = { index: false };

const LONGEST_DESCRIPTION = 160;
const USUAL_PHOTO = "/images/share.jpg";

type PagePreview = {
  title: string;
  description?: string | null;
  /** The page's main address, without filters and the like. */
  path: string;
  photo?: string | null;
};

/** What search engines and shared links show for a page. */
export function describePage({ description, path, photo, title }: PagePreview): Metadata {
  const words = shorten(description || HOME_DESCRIPTION);

  return {
    title,
    description: words,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: BRAND, title, description: words, url: path, images: [toSharedPhoto(photo)] }
  };
}

function shorten(text: string) {
  const words = text.replace(/\s+/g, " ").trim();

  return words.length > LONGEST_DESCRIPTION ? `${words.slice(0, LONGEST_DESCRIPTION).replace(/\s+\S*$/, "")}…` : words;
}

/** Not every chat app can show a modern photo format, so ask the photo service for a JPG. */
function toSharedPhoto(url?: string | null) {
  if (!url || !/^https?:\/\//.test(url)) {
    return USUAL_PHOTO;
  }

  return url.replace(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(?=v\d+\/)/, "$1c_limit,w_1200,h_1200,f_jpg,q_auto/");
}
