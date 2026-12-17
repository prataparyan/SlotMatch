-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('COORDINATOR', 'VIEWER');

-- CreateEnum
CREATE TYPE "Strategy" AS ENUM ('greedy', 'optimized');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "username" VARCHAR(32) NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "digest" CHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "Drive" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "ownerId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sample" BOOLEAN NOT NULL DEFAULT false,
    "edges" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Drive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "driveId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "Role" NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("driveId","userId")
);

-- CreateTable
CREATE TABLE "Student" (
    "driveId" UUID NOT NULL,
    "id" VARCHAR(60) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "topic" VARCHAR(35) NOT NULL,
    "times" TEXT[],
    "position" INTEGER NOT NULL,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("driveId","id")
);

-- CreateTable
CREATE TABLE "Mentor" (
    "driveId" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,

    CONSTRAINT "Mentor_pkey" PRIMARY KEY ("driveId","name")
);

-- CreateTable
CREATE TABLE "Slot" (
    "driveId" UUID NOT NULL,
    "id" VARCHAR(60) NOT NULL,
    "mentor" VARCHAR(60) NOT NULL,
    "topic" VARCHAR(35) NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "active" BOOLEAN NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "Slot_pkey" PRIMARY KEY ("driveId","id")
);

-- CreateTable
CREATE TABLE "Assignment" (
    "driveId" UUID NOT NULL,
    "strategy" "Strategy" NOT NULL,
    "studentId" VARCHAR(60) NOT NULL,
    "slotId" VARCHAR(60) NOT NULL,

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("driveId","strategy","studentId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "Drive_ownerId_updatedAt_idx" ON "Drive"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX "Membership_userId_idx" ON "Membership"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_driveId_position_key" ON "Student"("driveId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Slot_driveId_position_key" ON "Slot"("driveId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Slot_driveId_mentor_time_key" ON "Slot"("driveId", "mentor", "time");

-- CreateIndex
CREATE INDEX "Assignment_driveId_studentId_idx" ON "Assignment"("driveId", "studentId");

-- CreateIndex
CREATE INDEX "Assignment_driveId_slotId_idx" ON "Assignment"("driveId", "slotId");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_driveId_strategy_slotId_key" ON "Assignment"("driveId", "strategy", "slotId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Drive" ADD CONSTRAINT "Drive_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_driveId_fkey" FOREIGN KEY ("driveId") REFERENCES "Drive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_driveId_fkey" FOREIGN KEY ("driveId") REFERENCES "Drive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mentor" ADD CONSTRAINT "Mentor_driveId_fkey" FOREIGN KEY ("driveId") REFERENCES "Drive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Slot" ADD CONSTRAINT "Slot_driveId_fkey" FOREIGN KEY ("driveId") REFERENCES "Drive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Slot" ADD CONSTRAINT "Slot_driveId_mentor_fkey" FOREIGN KEY ("driveId", "mentor") REFERENCES "Mentor"("driveId", "name") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_driveId_studentId_fkey" FOREIGN KEY ("driveId", "studentId") REFERENCES "Student"("driveId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_driveId_slotId_fkey" FOREIGN KEY ("driveId", "slotId") REFERENCES "Slot"("driveId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
