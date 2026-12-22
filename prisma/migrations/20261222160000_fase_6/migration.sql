-- CreateEnum
CREATE TYPE "ListingKind" AS ENUM ('CAR', 'ITEM', 'CREDITS');

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "credits" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Property" (
    "playerId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 0,
    "readyAt" TIMESTAMPTZ(3) NOT NULL,
    "sold" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Property_pkey" PRIMARY KEY ("playerId","kind")
);

-- CreateTable
CREATE TABLE "Spot" (
    "country" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "ownerId" UUID,
    "building" INTEGER NOT NULL DEFAULT 0,
    "settledAt" TIMESTAMPTZ(3) NOT NULL,
    "protectedUntil" TIMESTAMPTZ(3),

    CONSTRAINT "Spot_pkey" PRIMARY KEY ("country","number")
);

-- CreateTable
CREATE TABLE "Land" (
    "country" TEXT NOT NULL,
    "ownerId" UUID,
    "pending" BIGINT NOT NULL DEFAULT 0,
    "settledAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Land_pkey" PRIMARY KEY ("country")
);

-- CreateTable
CREATE TABLE "StockPrice" (
    "stockId" TEXT NOT NULL,
    "roundAt" TIMESTAMPTZ(3) NOT NULL,
    "price" INTEGER NOT NULL,

    CONSTRAINT "StockPrice_pkey" PRIMARY KEY ("stockId","roundAt")
);

-- CreateTable
CREATE TABLE "StockHolding" (
    "playerId" UUID NOT NULL,
    "stockId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "cost" BIGINT NOT NULL,

    CONSTRAINT "StockHolding_pkey" PRIMARY KEY ("playerId","stockId")
);

-- CreateTable
CREATE TABLE "Listing" (
    "id" UUID NOT NULL,
    "sellerId" UUID NOT NULL,
    "kind" "ListingKind" NOT NULL,
    "itemId" TEXT,
    "carId" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "price" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Listing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Spot_ownerId_idx" ON "Spot"("ownerId");

-- CreateIndex
CREATE INDEX "Land_ownerId_idx" ON "Land"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_carId_key" ON "Listing"("carId");

-- CreateIndex
CREATE INDEX "Listing_createdAt_idx" ON "Listing"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "Listing_sellerId_idx" ON "Listing"("sellerId");

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Spot" ADD CONSTRAINT "Spot_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Land" ADD CONSTRAINT "Land_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockHolding" ADD CONSTRAINT "StockHolding_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regels die Prisma niet kent.
ALTER TABLE "Player" ADD CONSTRAINT "Player_credits_not_negative" CHECK ("credits" >= 0);
ALTER TABLE "Property" ADD CONSTRAINT "Property_level" CHECK ("level" BETWEEN 0 AND 3);
ALTER TABLE "Spot" ADD CONSTRAINT "Spot_values" CHECK ("number" >= 0 AND "building" BETWEEN 0 AND 3);
ALTER TABLE "Land" ADD CONSTRAINT "Land_pending_not_negative" CHECK ("pending" >= 0);
ALTER TABLE "StockPrice" ADD CONSTRAINT "StockPrice_positive" CHECK ("price" > 0);
ALTER TABLE "StockHolding" ADD CONSTRAINT "StockHolding_values" CHECK ("quantity" > 0 AND "cost" >= 0);
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_values" CHECK ("quantity" > 0 AND "price" > 0);
-- Eén land per speler.
CREATE UNIQUE INDEX "Land_owner_key" ON "Land" ("ownerId") WHERE "ownerId" IS NOT NULL;
