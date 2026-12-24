-- What a buyer really paid for each item and each delivery, so that we know what to give back.
-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "paidCents" INTEGER;

-- AlterTable
ALTER TABLE "order_deliveries" ADD COLUMN     "paidCents" INTEGER;
