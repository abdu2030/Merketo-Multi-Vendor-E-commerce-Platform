"use client";

import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Photo } from "@/components/ui/photo";
import { listSizes } from "@/lib/photo-sizes";

/** A buyer's photos, small. Choosing one opens it large, with the others under it. */
export function ReviewPhotos({ name, photos }: { name: string; photos: string[] }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const numbered = photos.map((src, index) => ({ alt: `Photo ${index + 1} from ${name}`, index, src }));

  if (!photos.length) {
    return null;
  }

  return (
    <>
      <ul className="mt-3 flex flex-wrap gap-2">
        {numbered.map(({ alt, index, src }) => (
          <li key={index}>
            <button aria-label={`${alt}, larger`} className="block" onClick={() => setChosen(index)} type="button">
              <Photo alt="" className="h-24 w-24" src={src} />
            </button>
          </li>
        ))}
      </ul>
      {chosen === null ? null : (
        <Dialog onClose={() => setChosen(null)} title={photos.length === 1 ? `A photo from ${name}` : `Photos from ${name}`}>
          <div className="mt-5 grid gap-4">
            {[numbered[chosen], ...numbered.filter(({ index }) => index !== chosen)].map(({ alt, index, src }) => (
              <img alt={alt} className="w-full bg-linen" key={index} sizes="(min-width: 640px) 610px, 100vw" src={src} srcSet={listSizes(src, "width")} />
            ))}
          </div>
        </Dialog>
      )}
    </>
  );
}
