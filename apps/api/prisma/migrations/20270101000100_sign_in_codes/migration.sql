-- Support staff get a code by email each time they sign in.
ALTER TABLE "users" ADD COLUMN "signInCodeHash" TEXT,
ADD COLUMN "signInCodeExpiresAt" TIMESTAMP(3);
