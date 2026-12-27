-- A buyer can say that something never came, and get the money back without sending anything.
ALTER TYPE "ReturnReason" ADD VALUE 'NOT_ARRIVED';

-- When they said that it came after all.
ALTER TABLE "order_items" ADD COLUMN "buyerGotItAt" TIMESTAMP(3);
