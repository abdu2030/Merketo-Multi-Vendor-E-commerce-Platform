-- Reports read the orders of a few days.
CREATE INDEX "orders_placedAt_idx" ON "orders"("placedAt");
