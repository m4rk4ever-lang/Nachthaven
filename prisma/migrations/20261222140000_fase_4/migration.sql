-- CreateEnum
CREATE TYPE "FamilyRole" AS ENUM ('OWNER', 'LEADER', 'MANAGER', 'RECRUITER', 'MEMBER');

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "familyId" UUID;

-- CreateTable
CREATE TABLE "Family" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT,
    "bio" TEXT NOT NULL DEFAULT '',
    "isBot" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "newUntil" TIMESTAMPTZ(3),
    "endedAt" TIMESTAMPTZ(3),
    "houses" INTEGER NOT NULL,
    "walls" INTEGER NOT NULL,
    "shares" INTEGER NOT NULL,
    "labs" INTEGER NOT NULL DEFAULT 0,
    "coffeeshops" INTEGER NOT NULL DEFAULT 0,
    "crusher" INTEGER NOT NULL DEFAULT 0,
    "energy" INTEGER NOT NULL,
    "wagePerShare" BIGINT NOT NULL DEFAULT 0,
    "lastHour" TEXT NOT NULL DEFAULT '',
    "crusherHour" TIMESTAMPTZ(3),
    "crusherUsed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Family_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyMember" (
    "playerId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "role" "FamilyRole" NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FamilyMember_pkey" PRIMARY KEY ("playerId")
);

-- CreateTable
CREATE TABLE "FamilyApplication" (
    "playerId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FamilyApplication_pkey" PRIMARY KEY ("playerId","familyId")
);

-- CreateTable
CREATE TABLE "FamilyPost" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "topicId" UUID,
    "title" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FamilyPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyAttack" (
    "id" BIGSERIAL NOT NULL,
    "attackerId" UUID NOT NULL,
    "defenderId" UUID NOT NULL,
    "playerName" TEXT NOT NULL,
    "bullets" INTEGER NOT NULL,
    "damage" TEXT NOT NULL,
    "fallen" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FamilyAttack_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Family_nameKey_key" ON "Family"("nameKey");

-- CreateIndex
CREATE INDEX "Family_endedAt_idx" ON "Family"("endedAt");

-- CreateIndex
CREATE INDEX "FamilyMember_familyId_idx" ON "FamilyMember"("familyId");

-- CreateIndex
CREATE INDEX "FamilyApplication_familyId_idx" ON "FamilyApplication"("familyId");

-- CreateIndex
CREATE INDEX "FamilyPost_familyId_topicId_createdAt_idx" ON "FamilyPost"("familyId", "topicId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "FamilyAttack_createdAt_idx" ON "FamilyAttack"("createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Account_familyId_key" ON "Account"("familyId");

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyMember" ADD CONSTRAINT "FamilyMember_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyMember" ADD CONSTRAINT "FamilyMember_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyApplication" ADD CONSTRAINT "FamilyApplication_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyApplication" ADD CONSTRAINT "FamilyApplication_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPost" ADD CONSTRAINT "FamilyPost_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPost" ADD CONSTRAINT "FamilyPost_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPost" ADD CONSTRAINT "FamilyPost_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "FamilyPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyAttack" ADD CONSTRAINT "FamilyAttack_attackerId_fkey" FOREIGN KEY ("attackerId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyAttack" ADD CONSTRAINT "FamilyAttack_defenderId_fkey" FOREIGN KEY ("defenderId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regels die Prisma niet kent.
ALTER TABLE "Account" DROP CONSTRAINT "Account_owner";
ALTER TABLE "Account" ADD CONSTRAINT "Account_owner" CHECK (
  ("kind" = 'SYSTEM' AND "playerId" IS NULL AND "familyId" IS NULL AND "code" IS NOT NULL)
  OR ("kind" = 'FAMILY' AND "playerId" IS NULL AND "familyId" IS NOT NULL)
  OR ("kind" IN ('CASH', 'BANK') AND "playerId" IS NOT NULL AND "familyId" IS NULL)
);
ALTER TABLE "Family" ADD CONSTRAINT "Family_not_negative" CHECK (
  "houses" >= 0 AND "walls" >= 0 AND "shares" >= 0 AND "labs" >= 0 AND "coffeeshops" >= 0 AND "crusher" >= 0
  AND "energy" >= 0 AND "wagePerShare" >= 0 AND "crusherUsed" >= 0
);
-- Precies één owner per familie.
CREATE UNIQUE INDEX "FamilyMember_owner_key" ON "FamilyMember" ("familyId") WHERE "role" = 'OWNER';
