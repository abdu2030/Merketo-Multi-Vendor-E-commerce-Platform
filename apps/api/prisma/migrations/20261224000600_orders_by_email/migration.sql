-- Finds the orders of someone who bought without an account, by the email address they used.
-- CreateIndex
CREATE INDEX "orders_contactEmail_idx" ON "orders"("contactEmail");
