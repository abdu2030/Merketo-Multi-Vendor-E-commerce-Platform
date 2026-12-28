-- How often someone came to the shop, and from which site. Never who it was.
CREATE TABLE "visits" (
    "hour" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("hour","source")
);
