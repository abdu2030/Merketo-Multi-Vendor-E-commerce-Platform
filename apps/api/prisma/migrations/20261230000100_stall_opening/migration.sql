-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "openedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;

-- Every stall that has had something in the shop stays open.
UPDATE "stores" SET "openedAt" = "createdAt";

-- Shoppers couldn't find the others, so those get the same list of what is left as a new stall.
UPDATE "stores" SET "openedAt" = NULL
WHERE NOT EXISTS (SELECT 1 FROM "products" WHERE "storeId" = "stores"."id" AND ("status" = 'APPROVED' OR "inShopSince" IS NOT NULL))
  -- What is archived or back in review now has been in the shop too.
  AND NOT EXISTS (SELECT 1 FROM "audit_logs" WHERE "action" = 'PRODUCT_APPROVED' AND "metadata"->>'storeId' = "stores"."id")
  AND NOT EXISTS (SELECT 1 FROM "order_items" WHERE "storeId" = "stores"."id");
