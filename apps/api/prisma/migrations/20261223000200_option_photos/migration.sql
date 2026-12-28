-- Which of the product's photos shows an option. Without one, the product's first photo is used.
ALTER TABLE "product_variants" ADD COLUMN "imageId" TEXT;

CREATE INDEX "product_variants_imageId_idx" ON "product_variants"("imageId");

ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_imageId_fkey"
  FOREIGN KEY ("imageId") REFERENCES "product_images"("id") ON DELETE SET NULL ON UPDATE CASCADE;
