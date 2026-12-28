-- What each stall charges for delivery, and what a buyer was promised when they paid.
-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "dispatchDays" INTEGER;

-- CreateTable
CREATE TABLE "delivery_rates" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "freeFromCents" INTEGER,
    "minDays" INTEGER NOT NULL,
    "maxDays" INTEGER NOT NULL,

    CONSTRAINT "delivery_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_deliveries" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "sendBy" DATE NOT NULL,
    "arrivesFrom" DATE NOT NULL,
    "arrivesTo" DATE NOT NULL,

    CONSTRAINT "order_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "delivery_rates_storeId_place_key" ON "delivery_rates"("storeId", "place");

-- CreateIndex
CREATE INDEX "order_deliveries_storeId_idx" ON "order_deliveries"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "order_deliveries_orderId_storeId_key" ON "order_deliveries"("orderId", "storeId");

-- AddForeignKey
ALTER TABLE "delivery_rates" ADD CONSTRAINT "delivery_rates_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_deliveries" ADD CONSTRAINT "order_deliveries_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_deliveries" ADD CONSTRAINT "order_deliveries_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

