-- Who brings a parcel, and when it was packed, sent and delivered.
-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "courier" TEXT,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "packingAt" TIMESTAMP(3),
ADD COLUMN     "sentAt" TIMESTAMP(3);
