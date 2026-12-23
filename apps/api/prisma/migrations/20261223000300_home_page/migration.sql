-- What the marketplace team chose for the home page. Shoppers only ever see "published".
CREATE TABLE "home_page" (
  "id" TEXT NOT NULL DEFAULT 'home',
  "draft" JSONB,
  "published" JSONB,
  "publishedAt" TIMESTAMP(3),
  "revision" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "home_page_pkey" PRIMARY KEY ("id")
);

-- The only row. Nothing is chosen yet, so the shop keeps its usual home page.
INSERT INTO "home_page" ("updatedAt") VALUES (CURRENT_TIMESTAMP);

CREATE TABLE "site_photos" (
  "id" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "publicId" TEXT NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "site_photos_pkey" PRIMARY KEY ("id")
);
