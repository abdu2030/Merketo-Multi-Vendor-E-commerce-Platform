-- The last message that each side got an email about, so that nobody gets a second one before they have read it.
ALTER TABLE "chats" ADD COLUMN "buyerEmailedAt" TIMESTAMP(3), ADD COLUMN "stallEmailedAt" TIMESTAMP(3);

-- Finds the newest messages for those emails.
CREATE INDEX "chats_lastMessageAt_idx" ON "chats"("lastMessageAt");
