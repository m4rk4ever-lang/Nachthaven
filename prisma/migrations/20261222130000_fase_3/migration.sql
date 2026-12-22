-- CreateEnum
CREATE TYPE "CombatKind" AS ENUM ('ATTACK', 'MURDER', 'POLICE');

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "deaths" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "guards" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "heirId" UUID,
ADD COLUMN     "hiddenUntil" TIMESTAMPTZ(3),
ADD COLUMN     "home" TEXT NOT NULL DEFAULT 'geen',
ADD COLUMN     "murderBp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "murderPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "newcomerUntil" TIMESTAMPTZ(3),
ADD COLUMN     "protectedUntil" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "CombatLog" (
    "id" BIGSERIAL NOT NULL,
    "kind" "CombatKind" NOT NULL,
    "attackerId" UUID NOT NULL,
    "targetId" UUID,
    "success" BOOLEAN NOT NULL,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "bullets" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CombatLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DetectiveHire" (
    "id" UUID NOT NULL,
    "hirerId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "foundAt" TIMESTAMPTZ(3),

    CONSTRAINT "DetectiveHire_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bounty" (
    "id" UUID NOT NULL,
    "placerId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "anonymous" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Bounty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BountyReveal" (
    "bountyId" UUID NOT NULL,
    "playerId" UUID NOT NULL,

    CONSTRAINT "BountyReveal_pkey" PRIMARY KEY ("bountyId","playerId")
);

-- CreateTable
CREATE TABLE "BulletFactory" (
    "country" TEXT NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BulletFactory_pkey" PRIMARY KEY ("country")
);

-- CreateTable
CREATE TABLE "PoliceRound" (
    "roundAt" TIMESTAMPTZ(3) NOT NULL,
    "country" TEXT NOT NULL,
    "killed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PoliceRound_pkey" PRIMARY KEY ("roundAt","country")
);

-- CreateIndex
CREATE INDEX "CombatLog_attackerId_id_idx" ON "CombatLog"("attackerId", "id" DESC);

-- CreateIndex
CREATE INDEX "CombatLog_targetId_id_idx" ON "CombatLog"("targetId", "id" DESC);

-- CreateIndex
CREATE INDEX "DetectiveHire_hirerId_createdAt_idx" ON "DetectiveHire"("hirerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Bounty_targetId_closedAt_idx" ON "Bounty"("targetId", "closedAt");

-- CreateIndex
CREATE INDEX "Player_power_idx" ON "Player"("power" DESC);

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_heirId_fkey" FOREIGN KEY ("heirId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CombatLog" ADD CONSTRAINT "CombatLog_attackerId_fkey" FOREIGN KEY ("attackerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CombatLog" ADD CONSTRAINT "CombatLog_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetectiveHire" ADD CONSTRAINT "DetectiveHire_hirerId_fkey" FOREIGN KEY ("hirerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetectiveHire" ADD CONSTRAINT "DetectiveHire_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bounty" ADD CONSTRAINT "Bounty_placerId_fkey" FOREIGN KEY ("placerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bounty" ADD CONSTRAINT "Bounty_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BountyReveal" ADD CONSTRAINT "BountyReveal_bountyId_fkey" FOREIGN KEY ("bountyId") REFERENCES "Bounty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BountyReveal" ADD CONSTRAINT "BountyReveal_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regels die Prisma niet kent.
ALTER TABLE "Player" ADD CONSTRAINT "Player_combat_values" CHECK (
  "murderBp" BETWEEN 0 AND 10000 AND "murderPoints" >= 0 AND "guards" BETWEEN 0 AND 10 AND "heirId" <> "id"
);
ALTER TABLE "BulletFactory" ADD CONSTRAINT "BulletFactory_stock_not_negative" CHECK ("stock" >= 0);
ALTER TABLE "Bounty" ADD CONSTRAINT "Bounty_valid" CHECK ("amount" > 0 AND "placerId" <> "targetId");
-- Hooguit één open premie per plaatser en doelwit.
CREATE UNIQUE INDEX "Bounty_open_key" ON "Bounty" ("placerId", "targetId") WHERE "closedAt" IS NULL;
