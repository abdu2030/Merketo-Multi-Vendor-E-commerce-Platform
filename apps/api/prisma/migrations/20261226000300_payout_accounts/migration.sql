-- Where a stall gets its money. Every change is a new row and the newest one counts, so we can always see where an older payout went.
CREATE TABLE "payout_accounts" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "holder" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payout_accounts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "payout_accounts_storeId_createdAt_idx" ON "payout_accounts"("storeId", "createdAt");

ALTER TABLE "payout_accounts" ADD CONSTRAINT "payout_accounts_storeId_fkey"
  FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
