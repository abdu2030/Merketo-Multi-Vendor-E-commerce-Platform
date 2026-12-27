"use client";

import Link from "@/components/ui/link";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { Photo } from "@/components/ui/photo";
import { formatMoney } from "@/lib/format";
import { SceneTag, SitePhoto, usualScene } from "@/lib/home-page";
import { listSizes } from "@/lib/photo-sizes";
import type { PublicProduct } from "@/lib/public-products";

type Size = { width: number; height: number };

const EDGE = 12;
/** From the end of a tag to the middle of its dot. */
const DOT = 15;

/** The main photo. On a wide screen, the things in it carry their name and price. */
export function Scene({ photo, tags }: { photo: SitePhoto | null; tags: SceneTag[] }) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const { alt, height, url, width } = photo ?? usualScene.photo;
  // The photo fills its frame, so it is often wider than that. These are the heights of the frame below.
  const widthAt = (frameHeight: number) => `${Math.round((frameHeight * width) / height)}px`;
  const focus = photo ? middleOf(tags) : { x: 40, y: 50 };

  useEffect(() => {
    const element = frame.current;

    if (!element) {
      return;
    }

    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return (
    <div className="relative h-[300px] overflow-hidden bg-linen sm:h-[420px] lg:h-auto" ref={frame}>
      <img
        alt={alt}
        className={`absolute inset-0 h-full w-full object-cover ${photo ? "" : "object-[74%_50%] lg:object-[40%_50%]"}`}
        fetchPriority="high"
        sizes={`(min-width: 1024px) max(100vw - 440px, ${widthAt(600)}), (min-width: 640px) max(100vw, ${widthAt(420)}), max(100vw, ${widthAt(300)})`}
        src={url}
        srcSet={listSizes(url, "width")}
        style={photo ? { objectPosition: `${focus.x}% ${focus.y}%` } : undefined}
      />
      {size
        ? tags.map(({ product, x, y }) => {
            const style = placeTag({ x, y }, focus, { width, height }, size);

            return style ? (
              <Link
                className="absolute hidden h-10 -translate-y-1/2 items-center gap-2.5 bg-paper px-2.5 text-sm font-medium text-ink hover:underline lg:flex"
                href={`/products/${product.slug}`}
                key={product.id}
                style={style}
              >
                <span aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-full bg-green" />
                <span className="truncate">{product.title}</span>
                <span className="font-semibold">{priceOf(product)}</span>
              </Link>
            ) : null;
          })
        : null}
    </div>
  );
}

/** On a small screen the tags would cover the photo, so the same products are listed below it. */
export function SceneProducts({ tags }: { tags: SceneTag[] }) {
  return tags.length ? (
    <section className="px-4 pt-7 sm:px-6 lg:hidden">
      <h2 className="text-2xl">In the photo</h2>
      <ul className="mt-3 border-b border-line">
        {tags.map(({ product }) => (
          <li className="border-t border-line" key={product.id}>
            <Link className="flex items-center gap-4 py-2.5" href={`/products/${product.slug}`}>
              <Photo alt="" className="h-14 w-14 flex-none" src={product.image?.url} />
              <span className="min-w-0 flex-1">{product.title}</span>
              <span className="font-semibold">{priceOf(product)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  ) : null;
}

/** The photo is cropped to fill its frame, so work out where a point ends up, and leave out a tag whose point is cut off. */
function placeTag(point: { x: number; y: number }, focus: { x: number; y: number }, photo: Size, frame: Size): CSSProperties | null {
  const scale = Math.max(frame.width / photo.width, frame.height / photo.height);
  const along = (at: number, focusAt: number, whole: number, shown: number) => ((shown - whole) * focusAt) / 100 + (whole * at) / 100;
  const left = along(point.x, focus.x, photo.width * scale, frame.width);
  const top = along(point.y, focus.y, photo.height * scale, frame.height);

  if (left < 0 || left > frame.width || top < 0 || top > frame.height) {
    return null;
  }

  // A tag reaches towards the middle of the photo, where there is room for its words.
  const fromSide = Math.max(EDGE, (left > frame.width / 2 ? frame.width - left : left) - DOT);

  return {
    top: Math.min(Math.max(top, EDGE + 20), frame.height - EDGE - 20),
    maxWidth: frame.width - fromSide - EDGE,
    ...(left > frame.width / 2 ? { right: fromSide, flexDirection: "row-reverse" } : { left: fromSide })
  };
}

/** Keeps the tagged things in view, however the photo is cropped. */
function middleOf(tags: SceneTag[]) {
  const middle = (values: number[]) => (values.length ? (Math.min(...values) + Math.max(...values)) / 2 : 50);

  return { x: middle(tags.map(({ x }) => x)), y: middle(tags.map(({ y }) => y)) };
}

function priceOf({ currency, hasSeveralPrices, priceCents }: PublicProduct) {
  return `${hasSeveralPrices ? "From " : ""}${formatMoney(priceCents, currency)}`;
}
