-- Someone without an account can pay. Until they do, their cart tells us which payments are theirs.
ALTER TABLE "payments" ALTER COLUMN "buyerId" DROP NOT NULL,
  ADD COLUMN "cartId" TEXT;
CREATE INDEX "payments_cartId_idx" ON "payments"("cartId");
ALTER TABLE "payments" ADD CONSTRAINT "payments_cartId_fkey"
  FOREIGN KEY ("cartId") REFERENCES "carts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Their order keeps who to write to, and the secret part of the link in those emails.
ALTER TABLE "orders" ALTER COLUMN "buyerId" DROP NOT NULL,
  ADD COLUMN "contactName" TEXT,
  ADD COLUMN "contactEmail" TEXT,
  ADD COLUMN "linkKey" TEXT;
CREATE UNIQUE INDEX "orders_linkKey_key" ON "orders"("linkKey");
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_or_contact_check"
  CHECK ("buyerId" IS NOT NULL OR ("contactName" IS NOT NULL AND "contactEmail" IS NOT NULL AND "linkKey" IS NOT NULL));
