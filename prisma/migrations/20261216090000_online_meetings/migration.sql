-- Online Meetings (optional module online_meetings): parent-teacher meetings by video — a whole class or one
-- student's parents. Add-only. shared/meetings/meetingService.js
-- CreateEnum
CREATE TYPE "OnlineMeetingKind" AS ENUM ('CLASS', 'PARENT');

-- CreateEnum
CREATE TYPE "OnlineMeetingStatus" AS ENUM ('SCHEDULED', 'CANCELLED');

-- CreateTable
CREATE TABLE "OnlineMeeting" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "kind" "OnlineMeetingKind" NOT NULL,
    "title" TEXT NOT NULL,
    "agenda" TEXT,
    "sectionId" TEXT NOT NULL,
    "studentId" TEXT,
    "hostStaffId" TEXT,
    "createdById" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "durationMins" INTEGER NOT NULL DEFAULT 30,
    "provider" TEXT NOT NULL DEFAULT 'JITSI',
    "roomName" TEXT NOT NULL,
    "externalUrl" TEXT,
    "status" "OnlineMeetingStatus" NOT NULL DEFAULT 'SCHEDULED',
    "cancelReason" TEXT,
    "reminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineMeeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineMeetingJoin" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "studentId" TEXT,
    "role" TEXT NOT NULL,
    "firstJoinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastJoinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "joinCount" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "OnlineMeetingJoin_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlineMeeting_roomName_key" ON "OnlineMeeting"("roomName");

-- CreateIndex
CREATE INDEX "OnlineMeeting_institutionId_scheduledAt_idx" ON "OnlineMeeting"("institutionId", "scheduledAt");

-- CreateIndex
CREATE INDEX "OnlineMeeting_sectionId_scheduledAt_idx" ON "OnlineMeeting"("sectionId", "scheduledAt");

-- CreateIndex
CREATE INDEX "OnlineMeeting_studentId_scheduledAt_idx" ON "OnlineMeeting"("studentId", "scheduledAt");

-- CreateIndex
CREATE INDEX "OnlineMeeting_hostStaffId_scheduledAt_idx" ON "OnlineMeeting"("hostStaffId", "scheduledAt");

-- CreateIndex
CREATE INDEX "OnlineMeeting_status_reminderSentAt_scheduledAt_idx" ON "OnlineMeeting"("status", "reminderSentAt", "scheduledAt");

-- CreateIndex
CREATE INDEX "OnlineMeetingJoin_institutionId_idx" ON "OnlineMeetingJoin"("institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineMeetingJoin_meetingId_userId_key" ON "OnlineMeetingJoin"("meetingId", "userId");

-- AddForeignKey
ALTER TABLE "OnlineMeeting" ADD CONSTRAINT "OnlineMeeting_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineMeeting" ADD CONSTRAINT "OnlineMeeting_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineMeeting" ADD CONSTRAINT "OnlineMeeting_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineMeeting" ADD CONSTRAINT "OnlineMeeting_hostStaffId_fkey" FOREIGN KEY ("hostStaffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineMeetingJoin" ADD CONSTRAINT "OnlineMeetingJoin_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "OnlineMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

