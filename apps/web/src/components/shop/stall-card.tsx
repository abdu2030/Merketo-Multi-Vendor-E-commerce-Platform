import Link from "@/components/ui/link";
import { PhotoLabel, PhotoLabels } from "@/components/shop/photo-label";
import { Awning, stallColor } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { formatDay } from "@/lib/format";
import type { HomeStall } from "@/lib/home-page";

/** A stall with its own photo, or its newest product's, above a few things it sells. */
export function StallCard({ heading: Heading = "h3", isFirst, stall }: { heading?: "h2" | "h3"; isFirst?: boolean; stall: HomeStall }) {
  const { description, name, pause, photoUrl, products, slug } = stall;
  const [first] = products;
  const more = products.slice(photoUrl ? 0 : 1).slice(0, 2);

  return (
    <section>
      <div className="relative">
        <Photo
          alt={photoUrl ? `A photo from ${name}` : (first?.image?.altText ?? first?.title ?? "")}
          className="aspect-[4/3]"
          isFirst={isFirst}
          sizes="(min-width: 640px) 50vw, 100vw"
          src={photoUrl ?? first?.image?.url}
        />
        {pause ? (
          <PhotoLabels>
            <PhotoLabel>On a break{pause.reopensOn ? ` until ${formatDay(pause.reopensOn)}` : ""}</PhotoLabel>
          </PhotoLabels>
        ) : null}
      </div>
      <Awning color={stallColor(stall)} />
      <div className="mt-3.5 flex items-baseline justify-between gap-4">
        <Heading className="min-w-0 truncate text-2xl">{name}</Heading>
        <Link className="link whitespace-nowrap" href={`/stalls/${slug}`}>
          Visit stall<span className="sr-only">, {name}</span>
        </Link>
      </div>
      {description ? <p className="mt-1 line-clamp-2 text-muted">{description}</p> : null}
      <div className={`mt-4 grid gap-3 ${more.length > 1 ? "grid-cols-2" : ""}`}>
        {more.map((product) => (
          <Link aria-label={product.title} href={`/products/${product.slug}`} key={product.id}>
            <Photo alt="" className={more.length > 1 ? "aspect-square" : "aspect-[2/1]"} src={product.image?.url} />
          </Link>
        ))}
      </div>
    </section>
  );
}

export function StallGrid({ heading, isFirst, stalls }: { heading?: "h2" | "h3"; isFirst?: boolean; stalls: HomeStall[] }) {
  return (
    <div className={`grid gap-x-6 gap-y-12 sm:grid-cols-2 ${stalls.length > 2 ? "lg:grid-cols-3" : ""}`}>
      {stalls.map((stall, index) => (
        <StallCard heading={heading} isFirst={isFirst && index < 2} key={stall.id} stall={stall} />
      ))}
    </div>
  );
}
