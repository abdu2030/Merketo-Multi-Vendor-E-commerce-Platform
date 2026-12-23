-- A cart belongs to an account, or to a visitor whose browser holds the key to it. Only a hash of the key is kept.
ALTER TABLE "carts" ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN "visitorKeyHash" TEXT;
ALTER TABLE "carts" ADD CONSTRAINT "carts_one_owner_check"
  CHECK (("userId" IS NULL) <> ("visitorKeyHash" IS NULL));

CREATE UNIQUE INDEX "carts_visitorKeyHash_key" ON "carts"("visitorKeyHash");
