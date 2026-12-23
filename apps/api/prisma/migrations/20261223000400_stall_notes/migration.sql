-- What a seller says about sending orders and taking them back, for the stall's own page.
ALTER TABLE "stores" ADD COLUMN "deliveryNote" TEXT;
ALTER TABLE "stores" ADD COLUMN "returnsNote" TEXT;
