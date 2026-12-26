"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Close } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { PHOTO_TYPES } from "@/lib/photo-file";
import { type FormPhoto, MOST_PHOTOS } from "@/lib/product-form";

/** A product's photos in the seller's order. */
export function PhotoTiles({
  onAdd,
  onChange,
  photos,
  waitsForSave
}: {
  onAdd: (files: File[]) => void;
  /** Gets the newest photos, because one may finish uploading in the meantime. */
  onChange: (update: (photos: FormPhoto[]) => FormPhoto[]) => void;
  photos: FormPhoto[];
  waitsForSave: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [news, setNews] = useState("");
  const room = MOST_PHOTOS - photos.length;

  return (
    <div>
      <p className="text-sm font-medium" id="photos">
        Photos
      </p>
      <p className="mt-1 text-sm text-muted">
        Square photos in daylight look best. Shoppers see the first one in lists.
      </p>
      <ul aria-labelledby="photos" className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 xl:grid-cols-5" ref={list}>
        {photos.map(({ id, key, problem, url }, index) => {
          const name = `photo ${index + 1}`;

          return (
            <li key={key}>
              <div className="relative">
                <Photo alt={`Photo ${index + 1}`} className="aspect-square" src={url} />
                {index === 0 ? <span className="absolute bottom-0 left-0 bg-ink px-2 py-0.5 text-sm font-semibold text-paper">Main</span> : null}
                {id || problem ? null : <span className="absolute inset-x-0 top-0 bg-paper/90 px-2 py-1 text-sm font-semibold">{waitsForSave ? "Not saved yet" : "Adding..."}</span>}
              </div>
              <div className="flex">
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
        <li className={room > 0 ? "" : "sr-only"}>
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
      <p className={news.includes("left out") ? "mt-2 text-sm text-tomato" : "sr-only"} role="status">
        {news}
      </p>
    </div>
  );
}
