-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PreAdmissionStatus" ADD VALUE 'TEST_SCHEDULED';
ALTER TYPE "PreAdmissionStatus" ADD VALUE 'OFFERED';
ALTER TYPE "PreAdmissionStatus" ADD VALUE 'WITHDRAWN';

-- AlterTable
ALTER TABLE "Enquiry" ADD COLUMN     "convertedApplicationId" TEXT,
ADD COLUMN     "counsellorId" TEXT,
ADD COLUMN     "lostReason" TEXT;

-- AlterTable
ALTER TABLE "PreAdmissionApplication" ADD COLUMN     "counsellorId" TEXT,
ADD COLUMN     "enquiryId" TEXT,
ADD COLUMN     "followUpDate" TIMESTAMP(3),
ADD COLUMN     "lostAtStage" TEXT,
ADD COLUMN     "lostReason" TEXT,
ADD COLUMN     "offeredAt" TIMESTAMP(3),
ADD COLUMN     "stageChangedAt" TIMESTAMP(3),
ADD COLUMN     "testAt" TIMESTAMP(3),
ADD COLUMN     "testResult" TEXT,
ADD COLUMN     "testScore" DOUBLE PRECISION,
ADD COLUMN     "testVenue" TEXT;

-- CreateTable
CREATE TABLE "AdmissionStageLog" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "applicationId" TEXT,
    "enquiryId" TEXT,
    "fromStage" TEXT,
    "toStage" TEXT NOT NULL,
    "note" TEXT,
    "byUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdmissionStageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdmissionSeat" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "className" TEXT NOT NULL,
    "seats" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdmissionSeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdmissionStageLog_institutionId_createdAt_idx" ON "AdmissionStageLog"("institutionId", "createdAt");

-- CreateIndex
CREATE INDEX "AdmissionStageLog_applicationId_idx" ON "AdmissionStageLog"("applicationId");

-- CreateIndex
CREATE INDEX "AdmissionStageLog_enquiryId_idx" ON "AdmissionStageLog"("enquiryId");

-- CreateIndex
CREATE UNIQUE INDEX "AdmissionSeat_institutionId_academicYear_className_key" ON "AdmissionSeat"("institutionId", "academicYear", "className");

-- CreateIndex
CREATE INDEX "Enquiry_institutionId_followUpDate_idx" ON "Enquiry"("institutionId", "followUpDate");

-- CreateIndex
CREATE INDEX "PreAdmissionApplication_institutionId_followUpDate_idx" ON "PreAdmissionApplication"("institutionId", "followUpDate");

