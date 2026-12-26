-- Sellers can lower a price for a while. The price changes are kept, so that the old price shown next to a sale is one that shoppers really paid.
-- AlterTable
ALTER TABLE "products" ADD COLUMN     "inShopSince" TIMESTAMP(3),
ADD COLUMN     "leftShopAt" TIMESTAMP(3);

-- We don't know when the products of today got their price, but it was before anything about them last changed.
UPDATE "products" SET "inShopSince" = "updatedAt" WHERE "status" = 'APPROVED';

-- AlterTable
ALTER TABLE "product_variants" ADD COLUMN     "pricedSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "product_variants" SET "pricedSince" = "createdAt";

-- CreateTable
CREATE TABLE "product_sales" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_changes" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "fromCents" INTEGER NOT NULL,
    "toCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_sales_productId_endsAt_idx" ON "product_sales"("productId", "endsAt");

-- CreateIndex
CREATE INDEX "product_sales_startsAt_endsAt_idx" ON "product_sales"("startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "price_changes_productId_createdAt_idx" ON "price_changes"("productId", "createdAt");

-- AddForeignKey
ALTER TABLE "product_sales" ADD CONSTRAINT "product_sales_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_changes" ADD CONSTRAINT "price_changes_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
