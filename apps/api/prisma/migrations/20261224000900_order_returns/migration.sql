-- What buyers want to give back, with their photos and what the stall answered.
-- CreateEnum
CREATE TYPE "ReturnReason" AS ENUM ('FAULTY', 'NOT_AS_SHOWN', 'WRONG_THING', 'DOES_NOT_FIT', 'CHANGED_MIND');

-- CreateEnum
CREATE TYPE "ReturnStatus" AS ENUM ('ASKED', 'ACCEPTED', 'SENT', 'REFUNDED', 'REFUSED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN "returnId" TEXT;

-- CreateTable
CREATE TABLE "order_returns" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "reason" "ReturnReason" NOT NULL,
    "note" TEXT,
    "deliveryCents" INTEGER NOT NULL DEFAULT 0,
    "status" "ReturnStatus" NOT NULL DEFAULT 'ASKED',
    "answer" TEXT,
    "answeredBy" "RefundDecider",
    "answeredAt" TIMESTAMP(3),
    "courier" TEXT,
    "trackingNumber" TEXT,
    "sentAt" TIMESTAMP(3),
    "helpNote" TEXT,
    "helpAskedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "order_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_return_items" (
    "id" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,

    CONSTRAINT "order_return_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_return_photos" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "returnId" TEXT,
    "url" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_return_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "refunds_returnId_idx" ON "refunds"("returnId");

-- CreateIndex
CREATE INDEX "order_returns_orderId_idx" ON "order_returns"("orderId");

-- CreateIndex
CREATE INDEX "order_returns_storeId_status_idx" ON "order_returns"("storeId", "status");

-- CreateIndex
CREATE INDEX "order_returns_status_createdAt_idx" ON "order_returns"("status", "createdAt");

-- CreateIndex
CREATE INDEX "order_return_items_orderItemId_idx" ON "order_return_items"("orderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "order_return_items_returnId_orderItemId_key" ON "order_return_items"("returnId", "orderItemId");

-- CreateIndex
CREATE INDEX "order_return_photos_orderId_idx" ON "order_return_photos"("orderId");

-- CreateIndex
CREATE INDEX "order_return_photos_returnId_idx" ON "order_return_photos"("returnId");

-- AddForeignKey
ALTER TABLE "order_returns" ADD CONSTRAINT "order_returns_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_returns" ADD CONSTRAINT "order_returns_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "order_returns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_return_items" ADD CONSTRAINT "order_return_items_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "order_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_return_items" ADD CONSTRAINT "order_return_items_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_return_photos" ADD CONSTRAINT "order_return_photos_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_return_photos" ADD CONSTRAINT "order_return_photos_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "order_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Nobody can give back nothing, or less.
ALTER TABLE "order_return_items" ADD CONSTRAINT "order_return_items_check" CHECK ("quantity" > 0 AND "amountCents" > 0);
ALTER TABLE "order_returns" ADD CONSTRAINT "order_returns_deliveryCents_check" CHECK ("deliveryCents" >= 0);
