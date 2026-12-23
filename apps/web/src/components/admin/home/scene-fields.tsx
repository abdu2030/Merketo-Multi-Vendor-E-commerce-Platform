"use client";

import { PhotoField } from "@/components/admin/home/photo-field";
import { Field } from "@/components/ui/field";
import type { HomeScene, UploadedPhoto } from "@/lib/admin-home";
import { usualScene } from "@/lib/home-page";

/** The main photo and its words. */
export function SceneFields({
  onChange,
  onUpload,
  photos,
  scene
}: {
  onChange: (change: Partial<HomeScene>) => void;
  onUpload: (file: File) => Promise<UploadedPhoto>;
  photos: UploadedPhoto[];
  scene: HomeScene;
}) {
  const { photoId } = scene;
  const photo = photos.find(({ id }) => id === photoId) ?? usualScene.photo;

  return (
    <div className="mt-6 grid gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {/* The whole photo. The shop crops it to fit each screen. */}
      <div className="bg-linen" style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
        <img alt="" className="h-full w-full object-cover" src={photo.url} />
      </div>

      <div className="grid content-start gap-5">
        <PhotoField name="main photo" noPhoto="Go back to the usual photo" onChange={onChange} onUpload={onUpload} photos={photos} value={scene} />
        <Field hint="Leave it empty to keep the usual words." label="Large words">
          <input className="field" maxLength={60} onChange={(event) => onChange({ title: event.target.value })} placeholder={usualScene.title} value={scene.title} />
        </Field>
        <Field hint="One or two sentences. Leave it empty to keep the usual ones." label="Small words">
          <textarea className="field" maxLength={220} onChange={(event) => onChange({ text: event.target.value })} placeholder={usualScene.text} rows={4} value={scene.text} />
        </Field>
      </div>
    </div>
  );
}
