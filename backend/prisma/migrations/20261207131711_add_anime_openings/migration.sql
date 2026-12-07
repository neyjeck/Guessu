-- AlterEnum
ALTER TYPE "GameMode" ADD VALUE 'OPENING';

-- CreateTable
CREATE TABLE "AnimeOpening" (
    "id" TEXT NOT NULL,
    "animeId" INTEGER NOT NULL,
    "rootAnilistId" INTEGER NOT NULL,
    "sourceAnilistId" INTEGER NOT NULL,
    "slug" TEXT NOT NULL,
    "songTitle" TEXT NOT NULL,
    "artistName" TEXT,
    "audioUrl" TEXT NOT NULL,
    "videoUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnimeOpening_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnimeOpening_rootAnilistId_idx" ON "AnimeOpening"("rootAnilistId");

-- CreateIndex
CREATE INDEX "AnimeOpening_isActive_idx" ON "AnimeOpening"("isActive");

-- CreateIndex
CREATE INDEX "AnimeOpening_animeId_idx" ON "AnimeOpening"("animeId");

-- CreateIndex
CREATE UNIQUE INDEX "AnimeOpening_sourceAnilistId_slug_key" ON "AnimeOpening"("sourceAnilistId", "slug");

-- AddForeignKey
ALTER TABLE "AnimeOpening" ADD CONSTRAINT "AnimeOpening_animeId_fkey" FOREIGN KEY ("animeId") REFERENCES "Anime"("id") ON DELETE CASCADE ON UPDATE CASCADE;
