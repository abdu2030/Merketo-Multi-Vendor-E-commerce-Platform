-- A number for the courier to call. Addresses that were saved earlier don't have one.
-- AlterTable
ALTER TABLE "addresses" ADD COLUMN     "phone" TEXT;
