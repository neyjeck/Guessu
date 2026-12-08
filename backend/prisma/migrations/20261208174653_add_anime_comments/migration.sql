-- AlterEnum
ALTER TYPE "GameMode" ADD VALUE 'COMMENTS';

-- CreateTable
CREATE TABLE "AnimeComment" (
    "id" TEXT NOT NULL,
    "animeId" INTEGER NOT NULL,
    "rootAnilistId" INTEGER NOT NULL,
    "sourceAnilistId" INTEGER NOT NULL,
    "shikimoriCommentId" INTEGER NOT NULL,
    "stage" INTEGER NOT NULL,
    "authorNickname" TEXT NOT NULL,
    "authorAvatarUrl" TEXT,
    "rawText" TEXT NOT NULL,
    "redactedSpans" JSONB NOT NULL,
    "sourceUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnimeComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AnimeComment_shikimoriCommentId_key" ON "AnimeComment"("shikimoriCommentId");

-- CreateIndex
CREATE INDEX "AnimeComment_rootAnilistId_stage_idx" ON "AnimeComment"("rootAnilistId", "stage");

-- CreateIndex
CREATE INDEX "AnimeComment_rootAnilistId_isActive_idx" ON "AnimeComment"("rootAnilistId", "isActive");

-- CreateIndex
CREATE INDEX "AnimeComment_animeId_idx" ON "AnimeComment"("animeId");

-- AddForeignKey
ALTER TABLE "AnimeComment" ADD CONSTRAINT "AnimeComment_animeId_fkey" FOREIGN KEY ("animeId") REFERENCES "Anime"("id") ON DELETE CASCADE ON UPDATE CASCADE;
