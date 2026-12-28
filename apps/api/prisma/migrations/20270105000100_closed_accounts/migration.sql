-- When someone closed their account. The row stays, because orders and logs point to it, but nothing in it says who it was.
ALTER TABLE "users" ADD COLUMN "closedAt" TIMESTAMP(3);
