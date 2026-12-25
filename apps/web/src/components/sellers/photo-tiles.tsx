"use client";

import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowRight, Close } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { PHOTO_TYPES } from "@/lib/photo-file";
import { type FormPhoto, MOST_PHOTOS } from "@/lib/product-form";

/** A pointer that moves less than this was only a click, or an unsteady hand. */
const LEAST_MOVE = 6;

type Drag = { from: number; to: number; tile: DOMRect; x: number; y: number };

/** A product's photos in the seller's order. They can be dragged with a mouse or a finger, or moved with buttons. */
export function PhotoTiles({
  onAdd,
  onChange,
  photos,
  waitsForSave
}: {
  onAdd: (files: File[]) => void;
  /** Gets the newest photos, because one may finish uploading while another is dragged. */
  onChange: (update: (photos: FormPhoto[]) => FormPhoto[]) => void;
  photos: FormPhoto[];
  waitsForSave: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const stopDrag = useRef<() => void>(undefined);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [news, setNews] = useState("");
  const room = MOST_PHOTOS - photos.length;

  useEffect(() => () => stopDrag.current?.(), []);

  const move = (from: number, to: number) => {
    const { key } = photos[from];
    onChange((newest) => {
      const others = newest.filter((photo) => photo.key !== key);
      return [...others.slice(0, to), ...newest.filter((photo) => photo.key === key), ...others.slice(to)];
    });
    setNews(`Moved to place ${to + 1} of ${photos.length}.${to ? "" : " It’s the main photo now."}`);
  };

  const pickUp = (event: ReactPointerEvent, from: number) => {
    if (event.button !== 0 || !event.isPrimary || photos.length < 2) {
      return;
    }

    const { clientX, clientY } = event;
    const tiles = [...(list.current?.querySelectorAll("[data-photo]") ?? [])].map((tile) => tile.getBoundingClientRect());
    const scrolledFrom = window.scrollY;
    let to = from;
    let isMoving = false;

    const onMove = ({ clientX: x, clientY: y }: PointerEvent) => {
      isMoving ||= Math.hypot(x - clientX, y - clientY) >= LEAST_MOVE;

      if (isMoving) {
        const top = y + window.scrollY - scrolledFrom;
        const over = tiles.findIndex((tile) => x >= tile.left && x <= tile.right && top >= tile.top && top <= tile.bottom);
        to = over < 0 ? to : over;
        setDrag({ from, tile: tiles[from], to, x: x - clientX, y: y - clientY });
      }
    };
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onDrop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", onKey);
      setDrag(null);
    };
    const onDrop = () => {
      stop();

      if (to !== from) {
        move(from, to);
      }
    };
    const onKey = ({ key }: KeyboardEvent) => (key === "Escape" ? stop() : undefined);

    stopDrag.current = stop;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onDrop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", onKey);
  };

  /** Where a photo would be if the dragged one were dropped now. The page itself only changes then, so the finger never loses its photo. */
  const placeOf = (index: number) => {
    if (!drag) return index;
    if (index === drag.from) return drag.to;
    if (index > drag.from && index <= drag.to) return index - 1;
    return index < drag.from && index >= drag.to ? index + 1 : index;
  };

  return (
    <div>
      <p className="text-sm font-medium" id="photos">
        Photos
      </p>
      <p className="mt-1 text-sm text-muted">
        {photos.length > 1 ? "Drag them into order. Shoppers see the first one in lists." : "Square photos in daylight look best. Shoppers see the first one in lists."}
      </p>
      <ul aria-labelledby="photos" className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 xl:grid-cols-5" ref={list}>
        {photos.map(({ id, key, problem, url }, index) => {
          const name = `photo ${index + 1}`;
          const place = placeOf(index);
          const isHeld = drag?.from === index;

          return (
            <li data-photo key={key} style={{ order: place }}>
              <div
                className={`relative touch-pan-y select-none ${photos.length > 1 ? "cursor-grab" : ""} ${isHeld ? "outline-dashed outline-2 -outline-offset-2 outline-edge" : ""}`}
                onPointerDown={(event) => pickUp(event, index)}
              >
                <div className={`pointer-events-none ${isHeld ? "opacity-30" : ""}`}>
                  <Photo alt={`Photo ${index + 1}`} className="aspect-square" src={url} />
                </div>
                {place === 0 ? <span className="absolute bottom-0 left-0 bg-ink px-2 py-0.5 text-sm font-semibold text-paper">Main</span> : null}
                {id || problem ? null : <span className="absolute inset-x-0 top-0 bg-paper/90 px-2 py-1 text-sm font-semibold">{waitsForSave ? "Not saved yet" : "Adding..."}</span>}
              </div>
              <div className="flex">
                {(
                  [
                    [-1, ArrowLeft, "earlier"],
                    [1, ArrowRight, "later"]
                  ] as const
                ).map(([step, Icon, where]) => (
                  <button
                    aria-label={`Move ${name} ${where}`}
                    className="grid h-11 flex-1 place-items-center hover:bg-linen disabled:text-line disabled:hover:bg-transparent sm:h-9"
                    disabled={!photos[index + step]}
                    key={where}
                    onClick={({ currentTarget }) => {
                      flushSync(() => move(index, index + step));
                      // The tile has moved, and at either end this button is off. Keep the keyboard on the same photo.
                      const buttons = [...(currentTarget.parentElement?.querySelectorAll("button") ?? [])];
                      (currentTarget.disabled ? buttons.find(({ disabled }) => !disabled) : currentTarget)?.focus();
                    }}
                    type="button"
                  >
                    <Icon size={18} />
                  </button>
                ))}
                <button
                  aria-label={`Remove ${name}`}
                  className="grid h-11 flex-1 place-items-center hover:bg-linen sm:h-9"
                  onClick={() => {
                    // The way to add photos may only come back now.
                    flushSync(() => onChange((newest) => newest.filter((photo) => photo.key !== key)));
                    setNews(`Removed ${name}.`);
                    list.current?.querySelector<HTMLInputElement>("input")?.focus();
                  }}
                  type="button"
                >
                  <Close size={16} />
                </button>
              </div>
              {problem ? (
                <p className="text-sm text-tomato">
                  {problem}{" "}
                  <button className="link" onClick={() => onChange((newest) => newest.map((photo) => (photo.key === key ? { ...photo, problem: undefined } : photo)))} type="button">
                    Try again
                  </button>
                </p>
              ) : null}
            </li>
          );
        })}
        <li className={room > 0 ? "" : "sr-only"} style={{ order: photos.length }}>
          <label className="relative grid aspect-square cursor-pointer place-items-center border border-dashed border-edge px-2 text-center text-sm font-semibold focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink hover:bg-linen">
            {room > 0 ? (photos.length ? "Add more" : "Add photos") : "No room for more photos"}
            <input
              accept={PHOTO_TYPES}
              className="absolute inset-0 cursor-[inherit] opacity-0"
              disabled={room <= 0}
              multiple
              onChange={({ target }) => {
                const files = [...(target.files ?? [])];
                target.value = "";
                setNews(files.length > room ? `A product can have ${MOST_PHOTOS} photos, so we left out the rest.` : "");
                onAdd(files.slice(0, room));
              }}
              type="file"
            />
          </label>
        </li>
      </ul>
      {drag ? (
        <div className="pointer-events-none fixed z-20 cursor-grabbing shadow-menu" style={floatAt(drag)}>
          <Photo alt="" className="aspect-square" src={photos[drag.from]?.url} />
        </div>
      ) : null}
      <p className={news.includes("left out") ? "mt-2 text-sm text-tomato" : "sr-only"} role="status">
        {news}
      </p>
    </div>
  );
}

function floatAt({ tile, x, y }: Drag): CSSProperties {
  return { left: tile.left + x, top: tile.top + y, width: tile.width };
}
