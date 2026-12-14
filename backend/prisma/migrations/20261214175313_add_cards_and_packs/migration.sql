-- CreateEnum
CREATE TYPE "CardType" AS ENUM ('ANIME', 'CHARACTER');

-- CreateEnum
CREATE TYPE "CardRarity" AS ENUM ('E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS');

-- CreateEnum
CREATE TYPE "PackTier" AS ENUM ('COMMON', 'SILVER', 'GOLD', 'DIAMOND', 'JADE');

-- CreateTable
CREATE TABLE "Card" (
    "id" SERIAL NOT NULL,
    "type" "CardType" NOT NULL,
    "rarity" "CardRarity" NOT NULL,
    "externalId" INTEGER NOT NULL,
    "animeId" INTEGER,
    "nameEn" TEXT NOT NULL,
    "nameRu" TEXT,
    "nameUk" TEXT,
    "animeNameEn" TEXT,
    "animeNameRu" TEXT,
    "animeNameUk" TEXT,
    "imageUrl" TEXT NOT NULL,
    "popularity" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Card_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPack" (
    "id" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "tier" "PackTier" NOT NULL,
    "packType" "CardType" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserCard" (
    "id" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "cardId" INTEGER NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "obtainedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProfileCard" (
    "id" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "userCardId" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,

    CONSTRAINT "UserProfileCard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Card_type_rarity_idx" ON "Card"("type", "rarity");

-- CreateIndex
CREATE UNIQUE INDEX "Card_type_externalId_key" ON "Card"("type", "externalId");

-- CreateIndex
CREATE INDEX "UserPack_userId_idx" ON "UserPack"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserPack_userId_tier_packType_key" ON "UserPack"("userId", "tier", "packType");

-- CreateIndex
CREATE INDEX "UserCard_userId_idx" ON "UserCard"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserCard_userId_cardId_key" ON "UserCard"("userId", "cardId");

-- CreateIndex
CREATE UNIQUE INDEX "UserProfileCard_userId_slot_key" ON "UserProfileCard"("userId", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "UserProfileCard_userId_userCardId_key" ON "UserProfileCard"("userId", "userCardId");

-- AddForeignKey
ALTER TABLE "UserPack" ADD CONSTRAINT "UserPack_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserCard" ADD CONSTRAINT "UserCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserCard" ADD CONSTRAINT "UserCard_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProfileCard" ADD CONSTRAINT "UserProfileCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProfileCard" ADD CONSTRAINT "UserProfileCard_userCardId_fkey" FOREIGN KEY ("userCardId") REFERENCES "UserCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
