import type { Metadata } from "next";
import { SavedProducts } from "@/components/saved/saved-products";
import { ShopFrame } from "@/components/shop/shop-frame";

export const metadata: Metadata = { title: "Saved" };

export default function SavedPage() {
  return (
    <ShopFrame>
      <SavedProducts />
    </ShopFrame>
  );
}
