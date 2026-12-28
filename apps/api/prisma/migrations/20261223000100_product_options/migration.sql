-- Let a product come in options, such as colours and sizes, and remember which one a buyer chose.
-- This only adds columns, so the previous API version keeps working during a deploy.
ALTER TABLE "products" ADD COLUMN "optionNames" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "product_variants"
  ADD COLUMN "optionValues" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0,
  ALTER COLUMN "name" SET DEFAULT '',
  ALTER COLUMN "value" SET DEFAULT '';

ALTER TABLE "cart_items" ADD COLUMN "variantId" TEXT;
ALTER TABLE "order_items" ADD COLUMN "variantId" TEXT, ADD COLUMN "optionLabel" TEXT;

-- One product can be in a cart several times, once for each option.
DROP INDEX "cart_items_cartId_productId_key";
CREATE UNIQUE INDEX "cart_items_cartId_productId_variantId_key" ON "cart_items"("cartId", "productId", "variantId");
CREATE INDEX "cart_items_variantId_idx" ON "cart_items"("variantId");
CREATE INDEX "order_items_variantId_idx" ON "order_items"("variantId");

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_variantId_fkey"
  FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variantId_fkey"
  FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Variants were only ever shown, never chosen, and each held a single name and value. Turn any there
-- are into one option. The product's stock becomes the stock of its variants, as it is from now on.
UPDATE "products" SET
  "optionNames" = ARRAY[CASE WHEN old."names" = 1 THEN old."name" ELSE 'Option' END],
  "stockQuantity" = old."stock"
FROM (
  SELECT "productId", COUNT(DISTINCT "name") AS "names", MIN("name") AS "name", SUM("stockQuantity")::INTEGER AS "stock"
  FROM "product_variants" GROUP BY "productId"
) old
WHERE old."productId" = "products"."id";

UPDATE "product_variants" SET
  "optionValues" = ARRAY[CASE WHEN "products"."optionNames"[1] = "name" THEN "value" ELSE "name" || ' ' || "value" END]
FROM "products"
WHERE "products"."id" = "product_variants"."productId";
