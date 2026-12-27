import type { ReactNode } from "react";
import { ProductGrid } from "@/components/shop/product-card";
import { Photo } from "@/components/ui/photo";
import { Empty } from "@/components/ui/states";
import { plural } from "@/lib/format";
import type { Collection } from "@/lib/home-page";

/** Words on marigold beside a photo. */
export function CollectionPanel({
  children,
  className = "",
  isFirst,
  photo,
  text,
  title
}: {
  children?: ReactNode;
  className?: string;
  isFirst?: boolean;
  photo: { url: string; alt: string };
  text: string;
  title: ReactNode;
}) {
  return (
    <section className={`grid bg-marigold lg:grid-cols-2 ${className}`}>
      <div className="flex min-w-0 flex-col justify-between gap-8 px-4 py-8 sm:px-8 lg:p-12">
        {title}
        <div>
          {text ? <p className="max-w-md text-lg">{text}</p> : null}
          {children}
        </div>
      </div>
      <Photo alt={photo.alt} className="h-[280px] sm:h-[400px] lg:h-[500px]" isFirst={isFirst} sizes="(min-width: 1024px) 50vw, 100vw" src={photo.url} />
    </section>
  );
}

/** A collection's own page. */
export function CollectionView({ collection: { photo, products, text, title } }: { collection: Collection }) {
  const heading = <h1 className="break-words text-5xl lg:text-6xl">{title}</h1>;

  return (
    <div className="page pt-6 lg:pt-10">
      {photo ? (
        <CollectionPanel isFirst photo={photo} text={text} title={heading} />
      ) : (
        <>
          {heading}
          {text ? <p className="mt-4 max-w-2xl text-lg">{text}</p> : null}
        </>
      )}
      {products.length ? (
        <>
          <p className="mb-5 mt-8 text-muted">{plural(products.length, "product")}</p>
          <ProductGrid heading="h2" isFirst={!photo} products={products} />
        </>
      ) : (
        <div className="mt-8">
          <Empty title="Everything on this list has sold">Come back soon. We add new things often.</Empty>
        </div>
      )}
    </div>
  );
}
