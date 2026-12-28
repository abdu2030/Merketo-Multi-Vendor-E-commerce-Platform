import { ProductSheet } from "@/components/products/product-sheet";
import { useSeller } from "@/components/sellers/seller-shell";
import { Dialog } from "@/components/ui/dialog";
import { type ProductForm, toSheet } from "@/lib/product-form";
import type { SellerProductDetail } from "@/lib/seller-products";

/** The product's page in the shop, from what is in the form right now. */
export function ProductPreview({ form, onClose, saved }: { form: ProductForm; onClose: () => void; saved: SellerProductDetail }) {
  const { overview } = useSeller();

  return (
    <Dialog onClose={onClose} size="full" title="Preview">
      <p className="my-4 text-muted">This is how shoppers see it. Nothing can be bought here.</p>
      <div className="mx-auto max-w-page pb-28 lg:pb-0">
        <ProductSheet product={toSheet(form, saved)} store={overview?.store ?? { awningColor: null, name: "Your stall", slug: "" }} />
      </div>
    </Dialog>
  );
}
