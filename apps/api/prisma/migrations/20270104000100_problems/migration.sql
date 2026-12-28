-- What goes wrong in the shop, for its administrators. It never says who it happened to.
CREATE TYPE "ProblemKind" AS ENUM ('REQUEST', 'BACKGROUND', 'PAGE');

CREATE TABLE "problems" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" "ProblemKind" NOT NULL,
    "place" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "firstAt" TIMESTAMP(3) NOT NULL,
    "lastAt" TIMESTAMP(3) NOT NULL,
    "emailedAt" TIMESTAMP(3),

    CONSTRAINT "problems_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "problems_key_key" ON "problems"("key");
