-- A seller can close their stall for a while. Without a day to open again, it stays closed until the seller opens it.
ALTER TABLE "stores" ADD COLUMN "pausedAt" TIMESTAMP(3), ADD COLUMN "reopensOn" DATE;
