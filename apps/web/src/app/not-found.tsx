import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ShopFrame } from "@/components/shop/shop-frame";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <ShopFrame>
      <div className="page py-16 lg:py-28">
        <h1 className="max-w-3xl text-4xl lg:text-6xl">That page has packed up and gone</h1>
        <p className="mt-5 max-w-xl text-lg">The link may be old, or the product may have sold out for good.</p>
        <div className="mt-8 flex flex-wrap items-center gap-6">
          <Link className="btn" href="/products">
            Look around the shop
          </Link>
          <Link className="link" href="/">
            Go to the home page
          </Link>
        </div>
      </div>
    </ShopFrame>
  );
}
