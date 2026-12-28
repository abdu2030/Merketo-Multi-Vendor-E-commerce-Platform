"use client";

import { useState } from "react";
import { PhotoField } from "@/components/admin/home/photo-field";
import { ProductPicker } from "@/components/admin/home/product-picker";
import { Field } from "@/components/ui/field";
import { Photo } from "@/components/ui/photo";
import { ChosenProduct, HomeCollectionContent, MOST_IN_COLLECTION, UploadedPhoto } from "@/lib/admin-home";

/** One collection: its words, its photo and what is in it. */
export function CollectionFields({
  collection,
  onAddProduct,
  onChange,
  onMoveUp,
  onRemove,
  onUpload,
  photos,
  products
}: {
  collection: HomeCollectionContent;
  onAddProduct: (product: ChosenProduct) => void;
  onChange: (change: Partial<HomeCollectionContent>) => void;
  /** Missing for the first one. */
  onMoveUp?: () => void;
  onRemove: () => void;
  onUpload: (file: File) => Promise<UploadedPhoto>;
  photos: UploadedPhoto[];
  products: Map<string, ChosenProduct>;
}) {
  const [isPicking, setIsPicking] = useState(false);
  const { photoId, productIds, text, title } = collection;
  const photo = photos.find(({ id }) => id === photoId);
  const name = title.trim() || "New collection";
  const remove = (id: string) => onChange({ productIds: productIds.filter((other) => other !== id) });

  return (
    <li className="border-t border-line py-7">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 className="min-w-0 break-words text-2xl">{name}</h3>
        <div className="flex gap-5">
          {onMoveUp ? (
            <button aria-label={`Move ${name} up`} className="link text-sm" onClick={onMoveUp} type="button">
              Move up
            </button>
          ) : null}
          <button aria-label={`Remove ${name}`} className="link text-sm" onClick={onRemove} type="button">
            Remove
          </button>
        </div>
      </div>
      <div className="mt-5 grid gap-x-10 gap-y-6 xl:grid-cols-2">
        <div className="grid content-start gap-5">
          <Field label="Title">
            <input className="field" maxLength={60} onChange={(event) => onChange({ title: event.target.value })} placeholder="Good gifts under $50" value={title} />
          </Field>
          <Field label="A sentence about it (optional)">
            <textarea className="field" maxLength={220} onChange={(event) => onChange({ text: event.target.value })} rows={2} value={text} />
          </Field>
          {photo ? <Photo alt="" className="aspect-[3/2] max-w-xs" src={photo.url} /> : null}
          <PhotoField name="photo" noPhoto="Use no photo" onChange={onChange} onUpload={onUpload} photos={photos} value={collection} />
          <p className="-mt-2 text-sm text-muted">
            {photoId ? "With a photo, it’s a large yellow panel on the home page." : "Without a photo, its first four products are shown in a row."}
          </p>
        </div>
        <div>
          <p className="text-sm font-medium">What’s in it</p>
          {productIds.length ? (
            <ol className="mt-1.5 border-b border-line">
              {productIds.map((id, index) => {
                const product = products.get(id);
                const productName = product?.title ?? "A deleted product";

                return (
                  <li className="flex items-center gap-3 border-t border-line py-2" key={id}>
                    <Photo alt="" className="h-11 w-11 flex-none" src={product?.imageUrl} />
                    <span className="min-w-0 flex-1">
                      {productName}
                      {product?.isOnSale ? null : <span className="block text-sm text-tomato">Not on sale now, so shoppers don’t see it.</span>}
                    </span>
                    {index ? (
                      <button aria-label={`Move ${productName} up`} className="link text-sm" onClick={() => onChange({ productIds: moveUp(productIds, index) })} type="button">
                        Up
                      </button>
                    ) : null}
                    <button aria-label={`Remove ${productName}`} className="link text-sm" onClick={() => remove(id)} type="button">
                      Remove
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : null}
          <button className="btn btn-outline btn-small mt-3" onClick={() => setIsPicking(true)} type="button">
            Add products
          </button>
        </div>
      </div>

      {isPicking ? (
        <ProductPicker
          chosenIds={productIds}
          most={MOST_IN_COLLECTION}
          onAdd={(product) => {
            onAddProduct(product);
            onChange({ productIds: [...productIds, product.id] });
          }}
          onClose={() => setIsPicking(false)}
          onRemove={remove}
          title={`Add products to ${title.trim() || "this collection"}`}
        />
      ) : null}
    </li>
  );
}

export function moveUp<T>(items: T[], index: number) {
  return items.map((item, position) => (position === index - 1 ? items[index] : position === index ? items[index - 1] : item));
}
