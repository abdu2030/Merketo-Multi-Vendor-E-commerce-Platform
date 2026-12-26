-- What a stall gets for each thing it sold, saved with the order. A new fee or price later doesn't change it.
-- Orders from before this stay empty, because nobody agreed on a fee for them.
ALTER TABLE "order_items" ADD COLUMN "soldCents" INTEGER, ADD COLUMN "feeCents" INTEGER;
ALTER TABLE "order_deliveries" ADD COLUMN "earnedCents" INTEGER;
