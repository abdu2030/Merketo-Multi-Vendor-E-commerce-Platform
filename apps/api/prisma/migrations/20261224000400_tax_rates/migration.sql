-- What the marketplace adds for tax in each country, and the percentage that an order was charged.
-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "taxBasisPoints" INTEGER;

-- CreateTable
CREATE TABLE "tax_rates" (
    "country" TEXT NOT NULL,
    "basisPoints" INTEGER NOT NULL,
    "onDelivery" BOOLEAN NOT NULL,

    CONSTRAINT "tax_rates_pkey" PRIMARY KEY ("country")
);
