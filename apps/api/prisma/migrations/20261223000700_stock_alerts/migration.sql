-- Who wants one email when something sold out is back. People don't need an account for it.
CREATE TABLE "stock_alerts" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "variantId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "stock_alerts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stock_alerts_email_productId_variantId_key" ON "stock_alerts"("email", "productId", "variantId");
-- PostgreSQL counts two empty variantIds as different, so asking twice for a whole product needs its own rule.
CREATE UNIQUE INDEX "stock_alerts_email_productId_key" ON "stock_alerts"("email", "productId") WHERE "variantId" IS NULL;
CREATE INDEX "stock_alerts_productId_idx" ON "stock_alerts"("productId");
CREATE INDEX "stock_alerts_variantId_idx" ON "stock_alerts"("variantId");

ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_variantId_fkey"
  FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
