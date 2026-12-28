import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { PageLinks } from "@/components/shop/page-links";
import { ShopFrame } from "@/components/shop/shop-frame";
import { StallGrid } from "@/components/shop/stall-card";
import { Empty } from "@/components/ui/states";
import { getCategories } from "@/lib/categories";
import { describePage } from "@/lib/site";
import { getStalls } from "@/lib/stalls";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type Props = { searchParams: Promise<{ page?: string | string[] }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const page = await readPage(searchParams);

  return describePage({
    title: page > 1 ? `Stalls, page ${page}` : "Stalls",
    description: "Every independent stall in the marketplace, and what it sells.",
    path: page > 1 ? `/stalls?page=${page}` : "/stalls"
  });
}

export default async function StallsPage({ searchParams }: Props) {
  const page = await readPage(searchParams);
  const [stalls, categories] = await Promise.all([getStalls(page).catch(() => null), getCategories().catch(() => undefined)]);

  return (
    <ShopFrame active="stalls" categories={categories}>
      <div className="page pt-8 lg:pt-12">
        <h1 className="text-4xl lg:text-6xl">Stalls</h1>
        <p className="mb-9 mt-3 max-w-2xl text-lg">Each one belongs to an independent seller, who packs and sends your order.</p>
        {!stalls ? (
          <Empty action={<Link className="btn" href={`/stalls?page=${page}`}>Try again</Link>} title="We couldn’t load the stalls">
            Check your connection, wait a minute, then try again.
          </Empty>
        ) : stalls.items.length ? (
          <StallGrid heading="h2" isFirst stalls={stalls.items} />
        ) : (
          <Empty
            action={
              <Link className="btn" href={page > 1 ? "/stalls" : "/dashboard/seller/apply"}>
                {page > 1 ? "Go to the first page" : "Open a stall"}
              </Link>
            }
            title={page > 1 ? "There are no more stalls" : "The first stalls are still setting up"}
          >
            {page > 1 ? null : "Come back soon, or open one yourself."}
          </Empty>
        )}
        {stalls?.items.length ? <PageLinks hrefFor={(other) => `/stalls?page=${other}`} page={page} totalPages={stalls.meta.totalPages} /> : null}
      </div>
    </ShopFrame>
  );
}

async function readPage(searchParams: Props["searchParams"]) {
  return Math.max(1, Math.floor(Number((await searchParams).page)) || 1);
}
