-- Parents asking a teacher for an online meeting (module online_meetings) + the school's on/off switch. Add-only.
-- shared/meetings/meetingRequestService.js
-- CreateEnum
CREATE TYPE "OnlineMeetingRequestStatus" AS ENUM ('WAITING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED');

-- AlterTable
ALTER TABLE "InstitutionSettings" ADD COLUMN     "parentMeetingRequests" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "OnlineMeetingRequest" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "parentId" TEXT NOT NULL,
    "parentUserId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "message" TEXT,
    "preferred1At" TIMESTAMP(3) NOT NULL,
    "preferred2At" TIMESTAMP(3),
    "preferred3At" TIMESTAMP(3),
    "lastPreferredAt" TIMESTAMP(3) NOT NULL,
    "status" "OnlineMeetingRequestStatus" NOT NULL DEFAULT 'WAITING',
    "reason" TEXT,
    "meetingId" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineMeetingRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlineMeetingRequest_meetingId_key" ON "OnlineMeetingRequest"("meetingId");

-- CreateIndex
CREATE INDEX "OnlineMeetingRequest_institutionId_staffId_status_idx" ON "OnlineMeetingRequest"("institutionId", "staffId", "status");

-- CreateIndex
CREATE INDEX "OnlineMeetingRequest_institutionId_status_createdAt_idx" ON "OnlineMeetingRequest"("institutionId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OnlineMeetingRequest_studentId_createdAt_idx" ON "OnlineMeetingRequest"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "OnlineMeetingRequest_status_lastPreferredAt_idx" ON "OnlineMeetingRequest"("status", "lastPreferredAt");

-- AddForeignKey
ALTER TABLE "OnlineMeetingRequest" ADD CONSTRAINT "OnlineMeetingRequest_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineMeetingRequest" ADD CONSTRAINT "OnlineMeetingRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineMeetingRequest" ADD CONSTRAINT "OnlineMeetingRequest_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Parent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineMeetingRequest" ADD CONSTRAINT "OnlineMeetingRequest_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineMeetingRequest" ADD CONSTRAINT "OnlineMeetingRequest_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "OnlineMeeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

