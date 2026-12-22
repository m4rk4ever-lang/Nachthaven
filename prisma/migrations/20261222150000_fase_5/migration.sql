-- CreateEnum
CREATE TYPE "LobbyKind" AS ENUM ('HIGHWAY', 'ORGANIZED', 'DUNGEON', 'BATTLE', 'CIRCUIT');

-- CreateEnum
CREATE TYPE "ChallengeKind" AS ENUM ('ARM', 'RACE');

-- AlterTable
ALTER TABLE "Car" ADD COLUMN     "engine" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stickers" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tires" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Lobby" (
    "id" UUID NOT NULL,
    "kind" "LobbyKind" NOT NULL,
    "country" TEXT NOT NULL,
    "leaderName" TEXT NOT NULL,
    "stake" BIGINT NOT NULL DEFAULT 0,
    "inviteOnly" BOOLEAN NOT NULL DEFAULT false,
    "invited" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "doneAt" TIMESTAMPTZ(3),
    "result" TEXT NOT NULL DEFAULT '',
    "players" TEXT[],

    CONSTRAINT "Lobby_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LobbyMember" (
    "playerId" UUID NOT NULL,
    "lobbyId" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "choice" JSONB NOT NULL,
    "joinedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LobbyMember_pkey" PRIMARY KEY ("playerId")
);

-- CreateTable
CREATE TABLE "CasinoObject" (
    "game" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "ownerId" UUID,
    "maxBet" BIGINT NOT NULL,
    "profit" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "CasinoObject_pkey" PRIMARY KEY ("game","country")
);

-- CreateTable
CREATE TABLE "CasinoHand" (
    "playerId" UUID NOT NULL,
    "game" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "ownerId" UUID,
    "bet" BIGINT NOT NULL,
    "reserve" BIGINT NOT NULL,
    "state" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CasinoHand_pkey" PRIMARY KEY ("playerId")
);

-- CreateTable
CREATE TABLE "LotteryTicket" (
    "roundAt" TIMESTAMPTZ(3) NOT NULL,
    "playerId" UUID NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "LotteryTicket_pkey" PRIMARY KEY ("roundAt","playerId")
);

-- CreateTable
CREATE TABLE "LotteryDraw" (
    "roundAt" TIMESTAMPTZ(3) NOT NULL,
    "winner" TEXT NOT NULL,
    "prize" BIGINT NOT NULL,

    CONSTRAINT "LotteryDraw_pkey" PRIMARY KEY ("roundAt")
);

-- CreateTable
CREATE TABLE "Challenge" (
    "id" UUID NOT NULL,
    "kind" "ChallengeKind" NOT NULL,
    "creatorId" UUID NOT NULL,
    "stake" BIGINT NOT NULL,
    "forCar" BOOLEAN NOT NULL DEFAULT false,
    "carId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameLog" (
    "id" BIGSERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GameLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Lobby_kind_doneAt_createdAt_idx" ON "Lobby"("kind", "doneAt", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "LobbyMember_lobbyId_idx" ON "LobbyMember"("lobbyId");

-- CreateIndex
CREATE INDEX "Challenge_kind_createdAt_idx" ON "Challenge"("kind", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "GameLog_kind_id_idx" ON "GameLog"("kind", "id" DESC);

-- AddForeignKey
ALTER TABLE "LobbyMember" ADD CONSTRAINT "LobbyMember_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LobbyMember" ADD CONSTRAINT "LobbyMember_lobbyId_fkey" FOREIGN KEY ("lobbyId") REFERENCES "Lobby"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CasinoObject" ADD CONSTRAINT "CasinoObject_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CasinoHand" ADD CONSTRAINT "CasinoHand_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LotteryTicket" ADD CONSTRAINT "LotteryTicket_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Challenge" ADD CONSTRAINT "Challenge_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regels die Prisma niet kent.
ALTER TABLE "Car" ADD CONSTRAINT "Car_tuning" CHECK ("engine" BETWEEN 0 AND 5 AND "tires" BETWEEN 0 AND 5 AND "stickers" BETWEEN 0 AND 3);
ALTER TABLE "CasinoObject" ADD CONSTRAINT "CasinoObject_max_bet" CHECK ("maxBet" > 0);
ALTER TABLE "CasinoHand" ADD CONSTRAINT "CasinoHand_amounts" CHECK ("bet" > 0 AND "reserve" >= 0);
ALTER TABLE "LotteryTicket" ADD CONSTRAINT "LotteryTicket_count" CHECK ("count" > 0);
ALTER TABLE "Challenge" ADD CONSTRAINT "Challenge_stake" CHECK ("stake" >= 0 AND ("stake" > 0 OR "forCar"));
ALTER TABLE "Lobby" ADD CONSTRAINT "Lobby_stake" CHECK ("stake" >= 0);
