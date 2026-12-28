-- Money that we emailed the administrators about, so that they get one email about it.
CREATE TABLE "money_alerts" (
    "about" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "money_alerts_pkey" PRIMARY KEY ("about")
);
