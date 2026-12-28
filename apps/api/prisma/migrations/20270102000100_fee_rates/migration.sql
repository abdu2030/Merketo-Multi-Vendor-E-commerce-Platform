-- What the marketplace keeps, for everything (without a category) and for single categories.
CREATE TABLE "fee_rates" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT,
    "basisPoints" INTEGER NOT NULL,

    CONSTRAINT "fee_rates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fee_rates_categoryId_key" ON "fee_rates"("categoryId");

ALTER TABLE "fee_rates" ADD CONSTRAINT "fee_rates_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
