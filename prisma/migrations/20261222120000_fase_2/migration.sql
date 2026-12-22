-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "breakoutAt" TIMESTAMPTZ(3),
ADD COLUMN     "breakoutBp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "smuggleHour" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "Car" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "modelId" TEXT NOT NULL,
    "damage" INTEGER NOT NULL,
    "country" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Car_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Item" (
    "playerId" UUID NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "Item_pkey" PRIMARY KEY ("playerId","itemId")
);

-- CreateTable
CREATE TABLE "PimpState" (
    "playerId" UUID NOT NULL,
    "street" INTEGER NOT NULL DEFAULT 0,
    "windows" INTEGER NOT NULL DEFAULT 0,
    "settledAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PimpState_pkey" PRIMARY KEY ("playerId")
);

-- CreateTable
CREATE TABLE "SmugglePrice" (
    "hourAt" TIMESTAMPTZ(3) NOT NULL,
    "country" TEXT NOT NULL,
    "goodId" TEXT NOT NULL,
    "price" BIGINT NOT NULL,

    CONSTRAINT "SmugglePrice_pkey" PRIMARY KEY ("hourAt","country","goodId")
);

-- CreateIndex
CREATE INDEX "Car_playerId_idx" ON "Car"("playerId");

-- AddForeignKey
ALTER TABLE "Car" ADD CONSTRAINT "Car_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PimpState" ADD CONSTRAINT "PimpState_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regels die Prisma niet kent.
ALTER TABLE "Item" ADD CONSTRAINT "Item_quantity_not_negative" CHECK ("quantity" >= 0);
ALTER TABLE "Car" ADD CONSTRAINT "Car_damage" CHECK ("damage" BETWEEN 0 AND 99);
ALTER TABLE "PimpState" ADD CONSTRAINT "PimpState_not_negative" CHECK ("street" >= 0 AND "windows" >= 0);
ALTER TABLE "Player" ADD CONSTRAINT "Player_breakout_not_negative" CHECK ("breakoutBp" >= 0);
