-- CreateTable
CREATE TABLE "Brand" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "profileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT,
    "logoImage" BLOB,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Brand_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MediaKit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "profileId" TEXT NOT NULL,
    "periodLabel" TEXT,
    "reelViews" INTEGER,
    "likes" INTEGER,
    "followers" INTEGER,
    "reach" INTEGER,
    "engagementRate" REAL,
    "malePct" REAL,
    "femalePct" REAL,
    "ageBands" TEXT,
    "countries" TEXT,
    "cities" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MediaKit_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Brand_profileId_order_idx" ON "Brand"("profileId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "MediaKit_profileId_key" ON "MediaKit"("profileId");

