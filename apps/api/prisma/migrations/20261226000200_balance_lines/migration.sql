-- What a stall is owed, as a list that only ever gets longer: a line for each sale, and one for each time that money went back.
CREATE TABLE "balance_lines" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "itemsCents" INTEGER NOT NULL,
    "deliveryCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "balance_lines_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "balance_lines_storeId_idx" ON "balance_lines"("storeId");
CREATE INDEX "balance_lines_orderId_idx" ON "balance_lines"("orderId");

ALTER TABLE "balance_lines" ADD CONSTRAINT "balance_lines_storeId_fkey"
  FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_lines" ADD CONSTRAINT "balance_lines_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
