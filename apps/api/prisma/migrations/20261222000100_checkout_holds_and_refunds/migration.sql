-- Record what each buyer is paying for, whether its stock is held, and any refund owed.
-- Everything here is new and nullable, so the previous API version keeps working during a deploy.
CREATE TYPE "StockHoldStatus" AS ENUM ('HELD', 'USED', 'RELEASED');

ALTER TABLE "payments"
  ADD COLUMN "checkoutSnapshot" JSONB,
  ADD COLUMN "holdStatus" "StockHoldStatus",
  ADD COLUMN "holdExpiresAt" TIMESTAMP(3),
  ADD COLUMN "refundReason" TEXT,
  ADD COLUMN "refundRef" TEXT,
  ADD COLUMN "refundedAt" TIMESTAMP(3);

CREATE INDEX "payments_holdStatus_holdExpiresAt_idx" ON "payments"("holdStatus", "holdExpiresAt");
