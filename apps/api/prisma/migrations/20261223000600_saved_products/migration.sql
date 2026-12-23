-- What each person saved to look at later. Closing an account or removing a product takes its rows with it.
CREATE TABLE "saved_products" (
  "userId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "saved_products_pkey" PRIMARY KEY ("userId", "productId")
);

CREATE INDEX "saved_products_productId_idx" ON "saved_products"("productId");

ALTER TABLE "saved_products" ADD CONSTRAINT "saved_products_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "saved_products" ADD CONSTRAINT "saved_products_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
