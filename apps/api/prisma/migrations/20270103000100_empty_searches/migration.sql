-- What people looked for without finding anything. Only the words and how often, never who it was.
CREATE TABLE "empty_searches" (
    "hour" TIMESTAMP(3) NOT NULL,
    "words" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "empty_searches_pkey" PRIMARY KEY ("hour","words")
);
