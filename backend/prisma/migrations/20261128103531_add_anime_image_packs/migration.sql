-- CreateTable
CREATE TABLE "AnimeImagePack" (
    "id" TEXT NOT NULL,
    "animeId" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnimeImagePack_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AnimeImagePack_animeId_category_key" ON "AnimeImagePack"("animeId", "category");

-- AddForeignKey
ALTER TABLE "AnimeImagePack" ADD CONSTRAINT "AnimeImagePack_animeId_fkey" FOREIGN KEY ("animeId") REFERENCES "Anime"("id") ON DELETE CASCADE ON UPDATE CASCADE;
