"use client";

import { useId, useState } from "react";
import { Close } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { messageFrom } from "@/lib/format";
import { shrinkPhoto } from "@/lib/photo-file";

type AddedPhoto = { id: string; url: string };

/** Lets a shopper add a few photos, from their phone's camera too. Each one is sent as soon as it is chosen. */
export function PhotoPicker({
  hint,
  isDisabled = false,
  label,
  most,
  onBusy,
  onChange,
  photos,
  upload
}: {
  hint: string;
  isDisabled?: boolean;
  label: string;
  most: number;
  /** While photos are on their way, so that nobody leaves without them. */
  onBusy: (isBusy: boolean) => void;
  onChange: (photos: AddedPhoto[]) => void;
  photos: AddedPhoto[];
  upload: (file: string) => Promise<AddedPhoto>;
}) {
  const id = useId();
  const [adding, setAdding] = useState(0);
  const [error, setError] = useState("");
  const room = most - photos.length;

  async function add(files: File[]) {
    const chosen = files.slice(0, room);
    let added = photos;

    setError(files.length > room ? `You can add ${most} photos, so we left out the rest.` : "");
    onBusy(true);

    try {
      for (const [index, file] of chosen.entries()) {
        setAdding(chosen.length - index);
        added = [...added, await upload(await shrinkPhoto(file))];
        onChange(added);
      }
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t add that photo. Please try again."));
    } finally {
      setAdding(0);
      onBusy(false);
    }
  }

  return (
    <div>
      <p className="text-sm font-medium" id={id}>
        {label}
      </p>
      <p className="mt-1 text-sm text-muted">{hint}</p>
      <ul aria-labelledby={id} className="mt-3 flex flex-wrap gap-3">
        {photos.map((photo, index) => (
          <li className="relative" key={photo.id}>
            <Photo alt={`Photo ${index + 1}`} className="h-[88px] w-[88px]" src={photo.url} />
            <button
              aria-label={`Remove photo ${index + 1}`}
              className="absolute right-0 top-0 bg-paper p-1.5 hover:bg-linen"
              disabled={isDisabled || adding > 0}
              onClick={() => onChange(photos.filter((other) => other !== photo))}
              type="button"
            >
              <Close size={16} />
            </button>
          </li>
        ))}
        {room > 0 ? (
          <li>
            <label
              className={`relative grid h-[88px] w-[88px] place-items-center border border-dashed border-edge px-2 text-center text-sm font-semibold focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${
                isDisabled || adding ? "cursor-default text-muted" : "cursor-pointer hover:bg-linen"
              }`}
            >
              {adding ? "Adding..." : photos.length ? "Add more" : "Add photos"}
              <input
                accept="image/*"
                className="absolute inset-0 cursor-[inherit] opacity-0"
                disabled={isDisabled || adding > 0}
                multiple
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])];
                  event.target.value = "";

                  if (files.length) {
                    void add(files);
                  }
                }}
                type="file"
              />
            </label>
          </li>
        ) : null}
      </ul>
      <p className={error ? "mt-2 text-sm text-tomato" : "sr-only"} role="status">
        {error || (adding ? "Adding your photos..." : photos.length ? `${photos.length} of ${most} photos added.` : "")}
      </p>
    </div>
  );
}
