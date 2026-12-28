"use client";

import { KeyboardEvent, PointerEvent, useRef, useState } from "react";
import { PhotoField } from "@/components/admin/home/photo-field";
import { ProductPicker } from "@/components/admin/home/product-picker";
import { Field } from "@/components/ui/field";
import { ChosenProduct, HomeScene, HomeTag, MOST_TAGS, UploadedPhoto } from "@/lib/admin-home";
import { usualScene } from "@/lib/home-page";

const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The main photo, its words, and where each price tag sits on it. */
export function SceneFields({
  onAddProduct,
  onChange,
  onUpload,
  photos,
  products,
  scene
}: {
  onAddProduct: (product: ChosenProduct) => void;
  onChange: (change: Partial<HomeScene>) => void;
  onUpload: (file: File) => Promise<UploadedPhoto>;
  photos: UploadedPhoto[];
  products: Map<string, ChosenProduct>;
  scene: HomeScene;
}) {
  const [isPicking, setIsPicking] = useState(false);
  const picture = useRef<HTMLDivElement>(null);
  const { photoId, tags } = scene;
  const photo = photos.find(({ id }) => id === photoId) ?? usualScene.photo;

  const setTags = (next: HomeTag[]) => onChange({ tags: next });
  const move = (productId: string, x: number, y: number) =>
    setTags(tags.map((tag) => (tag.productId === productId ? { productId, x: toPercent(x), y: toPercent(y) } : tag)));
  const remove = (id: string) => setTags(tags.filter(({ productId }) => productId !== id));

  function drag(event: PointerEvent, productId: string) {
    const frame = picture.current?.getBoundingClientRect();

    if (frame && event.currentTarget.hasPointerCapture(event.pointerId)) {
      move(productId, ((event.clientX - frame.left) / frame.width) * 100, ((event.clientY - frame.top) / frame.height) * 100);
    }
  }

  function nudge(event: KeyboardEvent, { productId, x, y }: HomeTag) {
    const arrow = arrows[event.key];

    if (arrow) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      move(productId, x + arrow[0] * step, y + arrow[1] * step);
    }
  }

  return (
    <div className="mt-6 grid gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div>
        {/* The whole photo. The shop crops it to fit each screen, and moves the tags with it. */}
        <div className="relative bg-linen" ref={picture} style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
          <img alt="" className="h-full w-full object-cover" draggable={false} src={photo.url} />
          {tags.map((tag, index) => (
            <button
              aria-label={`Move the tag for ${products.get(tag.productId)?.title ?? "this product"}. ${tag.x}% across, ${tag.y}% down.`}
              className="absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full border-2 border-paper bg-green font-semibold text-paper shadow-menu active:cursor-grabbing"
              key={tag.productId}
              onKeyDown={(event) => nudge(event, tag)}
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={(event) => drag(event, tag.productId)}
              style={{ left: `${tag.x}%`, top: `${tag.y}%` }}
              type="button"
            >
              {index + 1}
            </button>
          ))}
        </div>
        <h3 className="mt-6 text-xl">Price tags on the photo</h3>
        <p className="mt-1 text-sm text-muted">
          {tags.length
            ? "Drag each number onto the thing it names, or select it and use the arrow keys."
            : "Name the things in the photo that people can buy. Each tag shows the price and opens the product."}
        </p>
        {tags.length ? (
          <ol className="mt-3 border-b border-line">
            {tags.map(({ productId }, index) => {
              const product = products.get(productId);

              return (
                <li className="flex items-center gap-4 border-t border-line py-2" key={productId}>
                  <span aria-hidden="true" className="w-4 flex-none font-semibold">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    {product?.title ?? "A deleted product"}
                    {product?.isOnSale ? null : <span className="block text-sm text-tomato">Not on sale now, so shoppers don’t see this tag.</span>}
                  </span>
                  <button aria-label={`Remove the tag for ${product?.title ?? "a deleted product"}`} className="link text-sm" onClick={() => remove(productId)} type="button">
                    Remove
                  </button>
                </li>
              );
            })}
          </ol>
        ) : null}
        {tags.length < MOST_TAGS ? (
          <button className="btn btn-outline btn-small mt-4" onClick={() => setIsPicking(true)} type="button">
            Add a tag
          </button>
        ) : null}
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

      {isPicking ? (
        <ProductPicker
          chosenIds={tags.map(({ productId }) => productId)}
          most={MOST_TAGS}
          onAdd={(product) => {
            onAddProduct(product);
            // New tags line up under each other, so that none hides another.
            setTags([...tags, { productId: product.id, x: 50, y: 20 + tags.length * 20 }]);
          }}
          onClose={() => setIsPicking(false)}
          onRemove={remove}
          title="Add price tags"
        />
      ) : null}
    </div>
  );
}

function toPercent(value: number) {
  return Math.round(Math.min(Math.max(value, 0), 100));
}
