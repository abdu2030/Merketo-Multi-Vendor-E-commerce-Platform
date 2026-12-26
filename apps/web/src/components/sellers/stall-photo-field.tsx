"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useSeller } from "@/components/sellers/seller-shell";
import { Field } from "@/components/ui/field";
import { Photo } from "@/components/ui/photo";
import { Notice } from "@/components/ui/states";
import { messageFrom } from "@/lib/format";
import { MOST_PHOTO_BYTES, PHOTO_TYPES, readPhoto } from "@/lib/photo-file";
import { uploadStallPhoto } from "@/lib/seller-dashboard";

/** The big photo at the top of a stall's page. A new one is saved as soon as it is chosen. */
export function StallPhotoField({ onSaved, photoUrl }: { onSaved: (url: string) => void; photoUrl?: string | null }) {
  const { accessToken } = useAuth();
  const { isOpen } = useSeller();
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");
  const [isSaved, setIsSaved] = useState(false);

  async function upload(file: File) {
    setIsSaved(false);
    setError("");

    if (file.size > MOST_PHOTO_BYTES) {
      setError("That photo is too big. Please use one under 5 MB.");
      return;
    }

    if (!accessToken) {
      setError("You’ve been signed out. Sign in again to save this.");
      return;
    }

    setIsUploading(true);

    try {
      onSaved((await uploadStallPhoto(await readPhoto(file), accessToken)).store.bannerUrl);
      setIsSaved(true);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t upload that photo. Please try again."));
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="mt-7 max-w-2xl">
      {photoUrl ? <Photo alt="The photo on your stall’s page" className="mb-4 aspect-[7/5] max-w-sm" src={photoUrl} /> : null}
      <Field
        hint={isUploading ? "Uploading your photo..." : "You, your workshop or your work. PNG, JPG, WEBP or GIF, up to 5 MB. Wide photos look best."}
        label={photoUrl ? "Change your stall’s photo" : "Add a photo of your stall"}
      >
        <input
          accept={PHOTO_TYPES}
          className="field h-auto py-2 file:mr-4 file:h-8 file:cursor-pointer file:rounded file:border-0 file:bg-linen file:px-3 file:font-semibold file:text-ink"
          disabled={isUploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";

            if (file) {
              void upload(file);
            }
          }}
          type="file"
        />
      </Field>
      {error ? <Notice className="mt-4">{error}</Notice> : null}
      {isSaved ? (
        <Notice className="mt-4" tone="good">
          Saved.{isOpen ? " Shoppers see your new photo right away." : null}
        </Notice>
      ) : null}
    </div>
  );
}
