"use client";

import { useId, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Photo } from "@/components/ui/photo";
import { Notice } from "@/components/ui/states";
import type { UploadedPhoto } from "@/lib/admin-home";
import { messageFrom } from "@/lib/format";
import { MOST_PHOTO_BYTES, PHOTO_TYPES } from "@/lib/photo-file";

type Value = { photoId: string | null; photoAlt: string };

/** A button that opens the photos, and a description for the one that is chosen. */
export function PhotoField({
  name,
  noPhoto,
  onChange,
  onUpload,
  photos,
  value: { photoAlt, photoId }
}: {
  /** Which photo this is, such as "main photo". */
  name: string;
  /** What choosing no photo is called. */
  noPhoto: string;
  onChange: (value: Value) => void;
  onUpload: (file: File) => Promise<UploadedPhoto>;
  photos: UploadedPhoto[];
  value: Value;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");
  const uploadId = useId();

  function choose(id: string | null) {
    // Another photo needs another description.
    onChange({ photoId: id, photoAlt: id === photoId ? photoAlt : "" });
    setIsOpen(false);
  }

  async function upload(file: File) {
    if (file.size > MOST_PHOTO_BYTES) {
      setError("That photo is too big. Please use one under 5 MB.");
      return;
    }

    setIsUploading(true);
    setError("");

    try {
      choose((await onUpload(file)).id);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t upload that photo. Please try again."));
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <>
      <button className="btn btn-outline btn-small justify-self-start" onClick={() => setIsOpen(true)} type="button">
        {photoId ? `Change the ${name}` : `Choose a ${name}`}
      </button>
      {photoId ? (
        <Field hint="Read aloud to people who can’t see it, for example “Six clay bowls drying on a shelf”." label={`What the ${name} shows`}>
          <input className="field" maxLength={200} onChange={(event) => onChange({ photoId, photoAlt: event.target.value })} value={photoAlt} />
        </Field>
      ) : null}

      {isOpen ? (
        <Dialog onClose={() => setIsOpen(false)} title={`Choose a ${name}`}>
          <div className="mt-5">
            <label className="mb-1.5 block text-sm font-medium" htmlFor={uploadId}>
              Upload a photo
            </label>
            <input
              accept={PHOTO_TYPES}
              className="field h-auto py-2 file:mr-4 file:h-8 file:cursor-pointer file:rounded file:border-0 file:bg-linen file:px-3 file:font-semibold file:text-ink"
              disabled={isUploading}
              id={uploadId}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";

                if (file) {
                  void upload(file);
                }
              }}
              type="file"
            />
            <p className="mt-1.5 text-sm text-muted" role="status">
              {isUploading ? "Uploading your photo..." : "PNG, JPG, WEBP or GIF, up to 5 MB. Wide photos of at least 1,600 pixels look best."}
            </p>
          </div>
          {error ? <Notice className="mt-4">{error}</Notice> : null}
          {photos.length ? (
            <>
              <h3 className="mt-7 text-lg">Or use one you uploaded before</h3>
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {photos.map(({ id, url }, index) => (
                  <li key={id}>
                    <button
                      aria-label={`Use photo ${index + 1}`}
                      aria-pressed={id === photoId}
                      className="block w-full border-2 border-transparent p-0.5 hover:border-edge aria-pressed:border-ink"
                      onClick={() => choose(id)}
                      type="button"
                    >
                      <Photo alt="" className="aspect-[3/2]" src={url} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {photoId ? (
            <button className="link mt-6" onClick={() => choose(null)} type="button">
              {noPhoto}
            </button>
          ) : null}
        </Dialog>
      ) : null}
    </>
  );
}
