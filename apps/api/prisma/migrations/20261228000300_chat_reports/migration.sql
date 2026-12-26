-- Either side can report a conversation. An administrator can then read it, and close it.
-- CreateEnum
CREATE TYPE "ChatReportReason" AS ENUM ('RUDE', 'PAY_ELSEWHERE', 'SPAM', 'OTHER');

-- AlterTable
ALTER TABLE "chats" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedFor" TEXT,
ADD COLUMN     "reportedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "chats_reportedAt_idx" ON "chats"("reportedAt");

-- CreateTable
CREATE TABLE "chat_reports" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "side" "ChatSide" NOT NULL,
    "reason" "ChatReportReason" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chat_reports_chatId_side_key" ON "chat_reports"("chatId", "side");

-- AddForeignKey
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

