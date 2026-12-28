-- Payouts are made every Friday, one for each stall. This table was made in the first version and never used, so it is empty.
DROP INDEX "payouts_storeId_idx";
ALTER TABLE "payouts"
  DROP COLUMN "paymentId",
  DROP COLUMN "provider",
  DROP COLUMN "providerRef",
  DROP COLUMN "scheduledAt",
  DROP COLUMN "metadata",
  ADD COLUMN "dueOn" DATE NOT NULL,
  ADD COLUMN "accountId" TEXT,
  ADD COLUMN "reference" TEXT;

CREATE UNIQUE INDEX "payouts_storeId_dueOn_key" ON "payouts"("storeId", "dueOn");
CREATE INDEX "payouts_accountId_idx" ON "payouts"("accountId");

ALTER TABLE "payouts" ADD CONSTRAINT "payouts_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "payout_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The payout that a line is in. Empty while the stall still has to get that money.
ALTER TABLE "balance_lines" ADD COLUMN "payoutId" TEXT;
DROP INDEX "balance_lines_storeId_idx";
CREATE INDEX "balance_lines_storeId_payoutId_idx" ON "balance_lines"("storeId", "payoutId");
CREATE INDEX "balance_lines_payoutId_idx" ON "balance_lines"("payoutId");

ALTER TABLE "balance_lines" ADD CONSTRAINT "balance_lines_payoutId_fkey"
  FOREIGN KEY ("payoutId") REFERENCES "payouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
