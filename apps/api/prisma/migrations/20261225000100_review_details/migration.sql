-- What a buyer bought and how it fits, their photos, the stall’s reply, and what people report.
-- CreateEnum
CREATE TYPE "ReviewFit" AS ENUM ('SMALL', 'AS_EXPECTED', 'LARGE');

-- CreateEnum
CREATE TYPE "ReportReason" AS ENUM ('FAKE', 'RUDE', 'PRIVATE_DETAILS', 'NOT_ABOUT_IT', 'OTHER');

-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "fit" "ReviewFit",
ADD COLUMN     "orderItemId" TEXT,
ADD COLUMN     "repliedAt" TIMESTAMP(3),
ADD COLUMN     "reply" TEXT,
ADD COLUMN     "takenDownFor" TEXT,
ADD COLUMN     "usualSize" TEXT,
ALTER COLUMN "buyerId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "review_photos" (
    "id" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "reviewId" TEXT,
    "url" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_reports" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "userId" TEXT,
    "reason" "ReportReason" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "review_photos_orderItemId_idx" ON "review_photos"("orderItemId");

-- CreateIndex
CREATE INDEX "review_photos_reviewId_idx" ON "review_photos"("reviewId");

-- CreateIndex
CREATE INDEX "review_reports_userId_idx" ON "review_reports"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "review_reports_reviewId_userId_key" ON "review_reports"("reviewId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_orderItemId_key" ON "reviews"("orderItemId");

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_photos" ADD CONSTRAINT "review_photos_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_photos" ADD CONSTRAINT "review_photos_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Somebody wrote it: an account, or whoever bought it without one.
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_writer_check" CHECK ("buyerId" IS NOT NULL OR "orderItemId" IS NOT NULL);
