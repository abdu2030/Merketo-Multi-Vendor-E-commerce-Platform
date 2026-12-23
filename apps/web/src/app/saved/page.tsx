import type { Metadata } from "next";
import { SavedProducts } from "@/components/saved/saved-products";
import { ShopFrame } from "@/components/shop/shop-frame";
import { unlisted } from "@/lib/site";

export const metadata: Metadata = { title: "Saved", robots: unlisted };

export default function SavedPage() {
  return (
    <ShopFrame>
      <SavedProducts />
    </ShopFrame>
  );
}
